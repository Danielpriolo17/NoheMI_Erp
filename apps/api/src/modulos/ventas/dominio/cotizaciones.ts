import type { EstadoCotizacion, PermisosCotizacion } from '@nohemi/contracts';
import { type DomainError, type Result, CERO, CIEN, Decimal, cantidad, dec, dinero, domainError, err, ok } from '@nohemi/domain-core';
import type { SesionPermisos } from './clientes';

/** Estados que se guardan; VENCIDA se deduce de la vigencia al consultar. */
export type EstadoGuardado = Exclude<EstadoCotizacion, 'VENCIDA'>;

export const numeroCotizacion = (n: bigint | number): string => `COT-${String(n).padStart(6, '0')}`;
export const codigoTicket = (n: bigint | number): string => `PV${String(n).padStart(8, '0')}`;

/** '2026-12-22' + 15 → '2027-01-06' (fechas de calendario, sin zona horaria). */
export function sumarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** Una cotización emitida (o convertida en parte) cuya vigencia ya pasó se muestra vencida. */
export function estadoVista(estado: EstadoGuardado, vigenteHasta: string, hoy: string): EstadoCotizacion {
  return (estado === 'EMITIDA' || estado === 'CONVERTIDA_PARCIAL') && vigenteHasta < hoy ? 'VENCIDA' : estado;
}

/** Subtotal sin IVA, IVA y total con flete (el transporte de carga va sin IVA). */
export function totalesCotizacion(lineas: readonly { subtotal: string; iva: string }[], flete: string) {
  const subtotal = lineas.reduce((t, l) => t.plus(dec(l.subtotal)), CERO);
  const impuestos = lineas.reduce((t, l) => t.plus(dec(l.iva)), CERO);
  const valorFlete = dinero(dec(flete));
  return {
    subtotal: dinero(subtotal).toFixed(2),
    impuestos: dinero(impuestos).toFixed(2),
    valorFlete: valorFlete.toFixed(2),
    total: dinero(subtotal).plus(dinero(impuestos)).plus(valorFlete).toFixed(2),
  };
}

export interface LineaPendiente {
  readonly id: string;
  readonly sku: string;
  readonly factor: string;
  readonly cantidadBase: string;
  readonly convertidaBase: string;
  readonly reservadaBase: string;
}

export interface PasoConversion {
  readonly lineaId: string;
  readonly cantidad: string;
  readonly cantidadBase: string;
  /** Unidades reservadas que se devuelven al disponible al convertir. */
  readonly liberarBase: string;
}

/**
 * RF-13 · Conversión parcial o total: cada cantidad pedida (en la presentación cotizada) no puede
 * superar lo pendiente de la línea. Lo reservado para esas unidades se libera.
 */
export function planConversion(lineas: readonly LineaPendiente[], pedido: readonly { lineaId: string; cantidad: string }[]): Result<PasoConversion[], DomainError> {
  const porId = new Map(lineas.map((l) => [l.id, l]));
  const vistos = new Set<string>();
  const pasos: PasoConversion[] = [];
  for (const p of pedido) {
    const l = porId.get(p.lineaId);
    if (!l) return err(domainError('VALIDACION', 'Una de las líneas no pertenece a esta cotización'));
    if (vistos.has(p.lineaId)) return err(domainError('VALIDACION', `La línea ${l.sku} está repetida`));
    vistos.add(p.lineaId);
    const base = cantidad(dec(p.cantidad).times(dec(l.factor)));
    const pendiente = dec(l.cantidadBase).minus(dec(l.convertidaBase));
    if (base.lte(0)) return err(domainError('VALIDACION', `La cantidad de ${l.sku} debe ser mayor que cero`));
    if (base.gt(pendiente)) {
      return err(domainError('VALIDACION', `${l.sku}: solo quedan ${pendiente.div(dec(l.factor)).toDecimalPlaces(4).toString()} por convertir`, { lineaId: l.id }));
    }
    pasos.push({ lineaId: l.id, cantidad: dec(p.cantidad).toString(), cantidadBase: base.toString(), liberarBase: Decimal.min(dec(l.reservadaBase), base).toString() });
  }
  return ok(pasos);
}

/** Tras convertir: CONVERTIDA si no queda nada pendiente; si no, CONVERTIDA_PARCIAL. */
export function estadoTrasConversion(lineas: readonly { cantidadBase: string; convertidaBase: string }[]): 'CONVERTIDA' | 'CONVERTIDA_PARCIAL' {
  return lineas.every((l) => dec(l.convertidaBase).gte(dec(l.cantidadBase))) ? 'CONVERTIDA' : 'CONVERTIDA_PARCIAL';
}

/** Horas de reserva pedidas frente al máximo parametrizado (0 = reservas desactivadas). */
export function validarReserva(horas: number, maximo: number): Result<number, DomainError> {
  if (horas === 0) return ok(0);
  if (maximo === 0) return err(domainError('VALIDACION', 'Las reservas temporales de inventario están desactivadas', { campo: 'reservaHoras' }));
  if (horas > maximo) return err(domainError('VALIDACION', `La reserva puede durar hasta ${maximo} horas`, { campo: 'reservaHoras' }));
  return ok(horas);
}

/** a ÷ b en porcentaje con 1 decimal; 0 si b es 0. */
export function porcentaje(a: string | number, b: string | number): string {
  const d = dec(b);
  return d.isZero() ? '0.0' : dec(a).times(CIEN).div(d).toDecimalPlaces(1).toFixed(1);
}

/** Lee un parámetro numérico entero dentro de [min, max]; si no, el valor por defecto. */
export function parametroEntero(valor: unknown, porDefecto: number, min: number, max: number): number {
  const n = typeof valor === 'number' ? valor : typeof valor === 'string' ? Number(valor) : Number.NaN;
  return Number.isInteger(n) && n >= min && n <= max ? n : porDefecto;
}

/** Con alcance PROPIO (vendedor, cajero) solo se ven y operan las cotizaciones propias. */
export const veTodas = (s: SesionPermisos): boolean => s.permisos['cotizaciones:leer'] !== undefined && s.permisos['cotizaciones:leer'] !== 'PROPIO';

/**
 * Matriz RBAC «3. Cotizaciones y preventa»: el vendedor crea y edita las suyas (E*); anular una
 * cotización emitida es del administrador (N). Un borrador lo descarta quien puede editarlo.
 */
export function permisosCotizacion(s: SesionPermisos, c: { vendedorId: string; estado: EstadoCotizacion }): PermisosCotizacion {
  const tiene = (p: string) => s.permisos[p] !== undefined;
  const editaEsta = tiene('cotizaciones:editar') && (s.permisos['cotizaciones:editar'] !== 'PROPIO' || c.vendedorId === s.usuarioId);
  const borrador = c.estado === 'BORRADOR';
  const viva = c.estado === 'EMITIDA' || c.estado === 'CONVERTIDA_PARCIAL' || c.estado === 'VENCIDA';
  return {
    editar: borrador && editaEsta,
    emitir: borrador && editaEsta,
    convertir: viva && editaEsta,
    anular: (borrador && editaEsta) || (viva && tiene('cotizaciones:anular')),
    duplicar: tiene('cotizaciones:crear'),
    enviar: !borrador && c.estado !== 'ANULADA' && editaEsta,
  };
}

/** El precio con IVA de una presentación (para mostrar y comparar). */
export const conIva = (precioSinIva: string, ivaPct: string): string =>
  dinero(dec(precioSinIva).times(CIEN.plus(dec(ivaPct))).div(CIEN)).toFixed(2);

/** Importes de una línea con la misma regla de la liquidación: subtotal redondeado y su IVA. */
export function importeLinea(precioUnitario: string, cantidadPresentacion: string, ivaPct: string) {
  const subtotal = dinero(dec(precioUnitario).times(dec(cantidadPresentacion)));
  const iva = dinero(subtotal.times(dec(ivaPct)).div(CIEN));
  return { subtotal: subtotal.toFixed(2), iva: iva.toFixed(2), total: subtotal.plus(iva).toFixed(2) };
}