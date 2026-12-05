import {
  type AlcanceConsecutivo, type AlertaFiscal, DIAS_ALERTA_VENCIMIENTO, type EstadoRegistro, TIPOS_DOCUMENTO, type TipoDocumento,
  UMBRAL_ALERTA_USO, requiereResolucion,
} from '@nohemi/contracts';
import { type DomainError, type Result, domainError, err, ok } from '@nohemi/domain-core';

/**
 * RF-03 · Reglas de numeración fiscal: rangos sin solapes, consecutivos estrictos sin
 * saltos, vigencia de la resolución y alertas preventivas (85 % del rango / 15 días).
 * Las fechas fiscales son fechas locales 'AAAA-MM-DD' (zona horaria del negocio).
 */

export interface Rango {
  readonly desde: number;
  readonly hasta: number;
}

export interface Uso {
  readonly usados: number;
  readonly total: number;
  readonly disponibles: number;
  /** 0–100 con un decimal. */
  readonly porcentaje: number;
}

/** `siguiente` es el próximo número a emitir: los usados son los anteriores a él. */
export function usoDeRango(r: Rango & { readonly siguiente: number }): Uso {
  const total = r.hasta - r.desde + 1;
  const usados = Math.min(Math.max(r.siguiente - r.desde, 0), total);
  return { usados, total, disponibles: total - usados, porcentaje: Math.floor((usados / total) * 1000) / 10 };
}

export const seSolapan = (a: Rango, b: Rango): boolean => a.desde <= b.hasta && b.desde <= a.hasta;

const formatoMiles = new Intl.NumberFormat('es-CO');
const rangoTexto = (r: Rango) => `${formatoMiles.format(r.desde)}–${formatoMiles.format(r.hasta)}`;
/** 'AAAA-MM-DD' → 'DD/MM/AAAA'. */
const fechaTexto = (iso: string) => iso.split('-').reverse().join('/');
/** "Documento equivalente POS" → "documento equivalente POS" (conserva siglas). */
const enFrase = (titulo: string) => titulo.charAt(0).toLowerCase() + titulo.slice(1);

/** Fecha local 'AAAA-MM-DD' de un instante en la zona horaria del negocio. */
export function fechaLocal(instante: Date, zonaHoraria: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: zonaHoraria, year: 'numeric', month: '2-digit', day: '2-digit' }).format(instante);
}

/** Días calendario de `desde` a `hasta` (negativo si `hasta` ya pasó). */
export function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);
}

// — Alta de resoluciones —

export interface ResolucionExistente extends Rango {
  readonly numeroResolucion: string;
}

export function validarNuevaResolucion(
  nueva: Rango & { readonly prefijo: string; readonly vigenteHasta: string },
  hoy: string,
  mismoPrefijo: readonly ResolucionExistente[],
): Result<void, DomainError> {
  if (nueva.vigenteHasta < hoy) return err(domainError('RESOLUCION_NO_VIGENTE', 'La resolución ya está vencida: no se puede registrar'));
  const cruce = mismoPrefijo.find((r) => seSolapan(r, nueva));
  if (cruce) {
    return err(
      domainError(
        'RANGO_SOLAPADO',
        `El rango ${rangoTexto(nueva)} del prefijo ${nueva.prefijo} se cruza con la resolución ${cruce.numeroResolucion} (${rangoTexto(cruce)})`,
      ),
    );
  }
  return ok(undefined);
}

// — Alta de consecutivos —

export interface ResolucionParaConsecutivo extends Rango {
  readonly tipoDocumento: TipoDocumento;
  readonly prefijo: string;
  readonly vigenteHasta: string;
  readonly estado: EstadoRegistro;
}

export interface ContextoNuevoConsecutivo {
  readonly resolucion: ResolucionParaConsecutivo | null;
  /** Todos los consecutivos (activos o no) con el mismo prefijo: los números nunca se reutilizan. */
  readonly mismoPrefijo: readonly Rango[];
  /** Consecutivos ACTIVOS del mismo documento y el mismo alcance. */
  readonly activosMismoAlcance: number;
}

export function validarNuevoConsecutivo(
  nuevo: Rango & { readonly tipoDocumento: TipoDocumento; readonly prefijo: string },
  ctx: ContextoNuevoConsecutivo,
  hoy: string,
): Result<void, DomainError> {
  const titulo = TIPOS_DOCUMENTO[nuevo.tipoDocumento].titulo;
  if (requiereResolucion(nuevo.tipoDocumento)) {
    const r = ctx.resolucion;
    if (!r) return err(domainError('NO_ENCONTRADO', 'La resolución seleccionada no existe'));
    if (r.estado !== 'ACTIVO') return err(domainError('RESOLUCION_NO_VIGENTE', 'La resolución está inactiva'));
    if (r.tipoDocumento !== nuevo.tipoDocumento) {
      return err(domainError('VALIDACION', `La resolución autoriza ${TIPOS_DOCUMENTO[r.tipoDocumento].titulo}, no ${titulo}`));
    }
    if (r.vigenteHasta < hoy) return err(domainError('RESOLUCION_NO_VIGENTE', 'La resolución está vencida'));
    if (nuevo.desde < r.desde || nuevo.hasta > r.hasta) {
      return err(domainError('VALIDACION', `El rango debe estar dentro de la resolución (${rangoTexto(r)})`));
    }
  }
  const cruce = ctx.mismoPrefijo.find((c) => seSolapan(c, nuevo));
  if (cruce) {
    return err(domainError('RANGO_SOLAPADO', `El rango ${rangoTexto(nuevo)} ya está asignado al consecutivo ${nuevo.prefijo} ${rangoTexto(cruce)}`));
  }
  if (ctx.activosMismoAlcance > 0) {
    return err(domainError('DUPLICADO', `Ya hay un consecutivo activo de ${titulo} con ese alcance: inactívelo antes de crear otro`));
  }
  return ok(undefined);
}

// — Emisión de números —

export interface ConsecutivoBloqueado extends Rango {
  readonly siguiente: number;
  readonly estado: EstadoRegistro;
  readonly alerta85Emitida: boolean;
  readonly resolucion: { readonly vigenteDesde: string; readonly vigenteHasta: string; readonly estado: EstadoRegistro } | null;
}

export interface Reserva {
  readonly numero: number;
  /** Primera vez que el uso alcanza el 85 %: se marca para notificar una sola vez. */
  readonly cruzaUmbral: boolean;
}

/** Decide el número a emitir sobre la fila ya bloqueada (SELECT … FOR UPDATE). */
export function decidirReserva(c: ConsecutivoBloqueado, hoy: string): Result<Reserva, DomainError> {
  if (c.estado !== 'ACTIVO') return err(domainError('SIN_NUMERACION', 'El consecutivo está inactivo'));
  if (c.resolucion) {
    if (c.resolucion.estado !== 'ACTIVO') return err(domainError('RESOLUCION_NO_VIGENTE', 'La resolución DIAN está inactiva'));
    if (hoy < c.resolucion.vigenteDesde) return err(domainError('RESOLUCION_NO_VIGENTE', `La resolución DIAN rige desde el ${fechaTexto(c.resolucion.vigenteDesde)}`));
    if (hoy > c.resolucion.vigenteHasta) return err(domainError('RESOLUCION_NO_VIGENTE', `La resolución DIAN venció el ${fechaTexto(c.resolucion.vigenteHasta)}`));
  }
  if (c.siguiente > c.hasta) return err(domainError('NUMERACION_AGOTADA', 'El rango autorizado se agotó: asigne un nuevo consecutivo'));
  const total = c.hasta - c.desde + 1;
  const usadosDespues = c.siguiente - c.desde + 1;
  return ok({ numero: c.siguiente, cruzaUmbral: !c.alerta85Emitida && usadosDespues / total >= UMBRAL_ALERTA_USO });
}

export interface Candidato {
  readonly id: string;
  readonly alcance: AlcanceConsecutivo;
  readonly terminalId: string | null;
  readonly sucursalId: string | null;
}

/** Precedencia: el de la terminal, luego el de su sucursal, luego el global. */
export function elegirConsecutivo(candidatos: readonly Candidato[], terminalId: string | null, sucursalId: string | null): string | null {
  return (
    (terminalId && candidatos.find((c) => c.alcance === 'TERMINAL' && c.terminalId === terminalId)?.id) ||
    (sucursalId && candidatos.find((c) => c.alcance === 'SUCURSAL' && c.sucursalId === sucursalId)?.id) ||
    candidatos.find((c) => c.alcance === 'GLOBAL')?.id ||
    null
  );
}

// — Alertas preventivas —

export interface ResolucionParaAlertas extends Rango {
  readonly id: string;
  readonly tipoDocumento: TipoDocumento;
  readonly numeroResolucion: string;
  readonly prefijo: string;
  readonly vigenteHasta: string;
  readonly estado: EstadoRegistro;
  readonly usados: number;
}

const textoDias = (d: number) => (d === 0 ? 'vence hoy' : d === 1 ? 'vence mañana' : `vence en ${d} días`);

export function alertasDeResolucion(r: ResolucionParaAlertas, hoy: string): AlertaFiscal[] {
  if (r.estado !== 'ACTIVO') return [];
  const alertas: AlertaFiscal[] = [];
  const nombre = `Resolución ${r.numeroResolucion} (${r.prefijo})`;
  const referencia = { tipo: 'resolucion' as const, id: r.id };
  const dias = diasEntre(hoy, r.vigenteHasta);
  if (dias < 0) {
    alertas.push({
      clave: `res:${r.id}:vencida`,
      tipo: 'VENCIDA',
      severidad: 'CRITICA',
      titulo: `${nombre} vencida`,
      detalle: `Venció el ${fechaTexto(r.vigenteHasta)}. No se puede emitir ${enFrase(TIPOS_DOCUMENTO[r.tipoDocumento].titulo)} con ella: tramite una nueva ante la DIAN.`,
      referencia,
    });
  } else if (dias <= DIAS_ALERTA_VENCIMIENTO) {
    alertas.push({
      clave: `res:${r.id}:vence`,
      tipo: 'VENCE_PRONTO',
      severidad: 'ADVERTENCIA',
      titulo: `${nombre} ${textoDias(dias)}`,
      detalle: `Vigente hasta el ${fechaTexto(r.vigenteHasta)}. Solicite la renovación ante la DIAN para no interrumpir la facturación.`,
      referencia,
    });
  }
  alertas.push(...alertasDeUso({ ...r, siguiente: r.desde + r.usados }, `res:${r.id}`, nombre, referencia));
  return alertas;
}

export interface ConsecutivoParaAlertas extends Rango {
  readonly id: string;
  readonly tipoDocumento: TipoDocumento;
  readonly prefijo: string;
  readonly siguiente: number;
  readonly estado: EstadoRegistro;
  /** "CAJA-01", "Sucursal Centro" o "Todas las sucursales". */
  readonly alcanceTexto: string;
  /** Su rango es toda la resolución: la alerta de la resolución ya lo cubre. */
  readonly cubreResolucionCompleta: boolean;
}

export function alertasDeConsecutivo(c: ConsecutivoParaAlertas): AlertaFiscal[] {
  if (c.estado !== 'ACTIVO' || c.cubreResolucionCompleta) return [];
  const nombre = `${TIPOS_DOCUMENTO[c.tipoDocumento].titulo} (${c.prefijo}) · ${c.alcanceTexto}`;
  return alertasDeUso(c, `con:${c.id}`, nombre, { tipo: 'consecutivo', id: c.id });
}

function alertasDeUso(r: Rango & { siguiente: number }, clave: string, nombre: string, referencia: AlertaFiscal['referencia']): AlertaFiscal[] {
  const uso = usoDeRango(r);
  if (uso.disponibles === 0) {
    return [{ clave: `${clave}:agotado`, tipo: 'RANGO_AGOTADO', severidad: 'CRITICA', titulo: `${nombre}: rango agotado`, detalle: `Se emitieron los ${formatoMiles.format(uso.total)} números autorizados.`, referencia }];
  }
  if (uso.usados / uso.total >= UMBRAL_ALERTA_USO) {
    return [
      {
        clave: `${clave}:uso`,
        tipo: 'USO_RANGO',
        severidad: 'ADVERTENCIA',
        titulo: `${nombre} al ${formatoMiles.format(uso.porcentaje)} %`,
        detalle: `Quedan ${formatoMiles.format(uso.disponibles)} de ${formatoMiles.format(uso.total)} números. Gestione el siguiente rango antes de agotarlo.`,
        referencia,
      },
    ];
  }
  return [];
}

/** Críticas primero; dentro de cada severidad, en el orden recibido. */
export const ordenarAlertas = (a: readonly AlertaFiscal[]): AlertaFiscal[] =>
  [...a].sort((x, y) => (x.severidad === y.severidad ? 0 : x.severidad === 'CRITICA' ? -1 : 1));