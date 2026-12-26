import type { AlcancePermiso, EstadoCredito, PermisosCliente, SegmentoCliente } from '@nohemi/contracts';
import { CERO, Decimal, dec, dinero } from '@nohemi/domain-core';

const PESOS = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
/** 1234567.5 → "$ 1.234.568" (para mensajes al usuario). */
export const pesos = (v: Decimal | string): string => PESOS.format(Number(v.toString()));

/** Porcentaje del cupo a partir del cual se avisa que está por agotarse. */
const UMBRAL_AVISO_CUPO = dec(80);

export interface DatosCredito {
  readonly activo: boolean;
  readonly cupo: string;
  readonly plazoDias: number;
  readonly diasGracia: number;
  /** Motivo del bloqueo decidido por cartera; null sin bloqueo. */
  readonly bloqueoManual: string | null;
  /** Saldo de las facturas a crédito pendientes. */
  readonly utilizado: string;
  readonly vencido: { readonly facturas: number; readonly saldo: string; readonly diasMoraMax: number };
}

const plural = (n: number, singular: string, varias: string) => `${n} ${n === 1 ? singular : varias}`;

/**
 * RF-12 / RF-23 · Estado del crédito del cliente. La mora más allá de los días de gracia y el
 * bloqueo de cartera impiden vender a crédito (no a contado). Orden de evaluación: inactivo,
 * bloqueo de cartera, mora, contado, cupo agotado.
 */
export function evaluarCredito(d: DatosCredito): EstadoCredito {
  const cupo = dinero(dec(d.cupo));
  const utilizado = dinero(dec(d.utilizado));
  const disponible = Decimal.max(cupo.minus(utilizado), CERO);
  const vencido = { facturas: d.vencido.facturas, saldo: dinero(dec(d.vencido.saldo)).toFixed(2), diasMoraMax: d.vencido.facturas > 0 ? d.vencido.diasMoraMax : 0 };
  const enMora = vencido.facturas > 0 && vencido.diasMoraMax > d.diasGracia;

  let estado: EstadoCredito['estado'];
  let motivo: string | null = null;
  if (!d.activo) {
    estado = 'INACTIVO';
    motivo = 'El cliente está inactivo';
  } else if (d.bloqueoManual !== null) {
    estado = 'BLOQUEADO_MANUAL';
    motivo = `Crédito suspendido por cartera: ${d.bloqueoManual}`;
  } else if (enMora) {
    estado = 'BLOQUEADO_MORA';
    motivo =
      `Cartera morosa: ${plural(vencido.facturas, 'factura vencida', 'facturas vencidas')} por ${pesos(vencido.saldo)}, ` +
      `con ${plural(vencido.diasMoraMax, 'día', 'días')} de mora (gracia: ${plural(d.diasGracia, 'día', 'días')})`;
  } else if (cupo.isZero()) {
    estado = 'CONTADO';
    motivo = 'Cliente de contado: no tiene cupo de crédito';
  } else if (disponible.isZero()) {
    estado = 'AGOTADO';
    motivo = `Cupo agotado: tiene ${pesos(utilizado)} en cartera de un cupo de ${pesos(cupo)}`;
  } else {
    estado = 'DISPONIBLE';
  }

  let alerta: string | null = null;
  if (vencido.facturas > 0 && !enMora && d.activo) {
    const restan = d.diasGracia - vencido.diasMoraMax;
    alerta = `${plural(vencido.facturas, 'factura vencida', 'facturas vencidas')} por ${pesos(vencido.saldo)}: el crédito se bloquea en ${plural(restan + 1, 'día', 'días')} si no se paga`;
  } else if (estado === 'DISPONIBLE' && utilizado.times(100).div(cupo).gte(UMBRAL_AVISO_CUPO)) {
    alerta = `Ha usado el ${utilizado.times(100).div(cupo).toDecimalPlaces(0, Decimal.ROUND_DOWN).toString()} % del cupo`;
  }

  return {
    estado,
    cupo: cupo.toFixed(2),
    utilizado: utilizado.toFixed(2),
    disponible: disponible.toFixed(2),
    plazoDias: d.plazoDias,
    diasGracia: d.diasGracia,
    vencido,
    puedeVenderCredito: estado === 'DISPONIBLE',
    motivo,
    alerta,
  };
}

/** Validación en tiempo real de un pedido a crédito contra el cupo disponible. */
export function validarPedidoCredito(c: EstadoCredito, monto: string): { aprobado: boolean; motivo: string | null } {
  if (!c.puedeVenderCredito) return { aprobado: false, motivo: c.motivo };
  const m = dinero(dec(monto));
  if (m.gt(dec(c.disponible))) {
    return { aprobado: false, motivo: `El pedido por ${pesos(m)} supera el cupo disponible de ${pesos(c.disponible)}` };
  }
  return { aprobado: true, motivo: null };
}

export interface SesionPermisos {
  readonly usuarioId: string;
  readonly permisos: Readonly<Record<string, AlcancePermiso>>;
}

/**
 * Matriz RBAC aplicada al cliente:
 *  - Ficha (contacto, obras, autorizados): cartera, cotizaciones con alcance global, el
 *    vendedor sobre sus clientes (asignados o creados por él) y el cajero sobre los que creó.
 *  - Segmento, lista, cupo, plazo y bloqueo: cartera (finanzas:editar). Levantar el bloqueo
 *    lo autoriza quien aprueba en cartera (finanzas:aprobar).
 */
export function permisosSobreCliente(s: SesionPermisos, c: { vendedorId: string | null; creadoPorId: string }): PermisosCliente {
  const tiene = (p: string) => s.permisos[p] !== undefined;
  const global = (p: string) => tiene(p) && s.permisos[p] !== 'PROPIO';
  const creadoPorMi = c.creadoPorId === s.usuarioId;
  const suyo = creadoPorMi || c.vendedorId === s.usuarioId;
  return {
    editarFicha: global('finanzas:editar') || global('cotizaciones:editar') || (tiene('cotizaciones:editar') && suyo) || (tiene('facturacion:crear') && creadoPorMi),
    editarCondiciones: global('finanzas:editar'),
    bloquear: global('finanzas:editar'),
    desbloquear: global('finanzas:aprobar'),
  };
}

/** Quien fija las condiciones comerciales al crear el cliente. */
export const fijaCondiciones = (s: SesionPermisos): boolean => s.permisos['finanzas:editar'] !== undefined && s.permisos['finanzas:editar'] !== 'PROPIO';

/** Ve las facturas pendientes del cliente (el vendedor solo ve el estado del cupo). */
export const veCartera = (s: SesionPermisos): boolean => s.permisos['finanzas:leer'] !== undefined && s.permisos['finanzas:leer'] !== 'PROPIO';

/** Lista sugerida para un segmento: la activa del mismo segmento o, si no hay, la predeterminada. */
export function listaParaSegmento<L extends { id: string; segmento: SegmentoCliente; predeterminada: boolean; codigo: string }>(
  segmento: SegmentoCliente,
  listas: readonly L[],
): L | null {
  const delSegmento = listas.filter((l) => l.segmento === segmento).sort((a, b) => Number(b.predeterminada) - Number(a.predeterminada) || a.codigo.localeCompare(b.codigo));
  return delSegmento[0] ?? listas.find((l) => l.predeterminada) ?? null;
}