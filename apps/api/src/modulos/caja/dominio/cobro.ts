/**
 * RF-14 / RF-18 · Reglas del cobro en caja: cuadre de pagos mixtos y vueltos, documento que se
 * emite, plan de entrega (inmediata, domicilio o parcial) y órdenes de alistamiento. Funciones puras.
 */
import { type MedioPago, type ModalidadEntrega, type PagoValidado, type TipoDocumentoVenta, MEDIOS_PAGO } from '@nohemi/contracts';
import { CERO, type Decimal, type DomainError, type Result, cantidad, dec, dinero, domainError, err, ok } from '@nohemi/domain-core';

export interface ResumenPagos {
  /** Vueltos del efectivo. */
  readonly cambio: string;
  /** Lo que queda en cartera del cliente (pago CREDITO_INTERNO). */
  readonly credito: string;
  /** Transferencias y cheques que tesorería debe confirmar. */
  readonly pendientesConfirmacion: number;
}

const pesos = (d: Decimal) => `$${d.toFixed(2)}`;

/**
 * Los pagos deben sumar exactamente el total de la venta. El efectivo es el único medio que
 * admite recibir más: la diferencia son los vueltos.
 */
export function resumirPagos(total: string, pagos: readonly PagoValidado[]): Result<ResumenPagos, DomainError> {
  const t = dinero(dec(total));
  const suma = dinero(pagos.reduce((s, p) => s.plus(dec(p.valor)), CERO));
  if (!suma.equals(t)) {
    const diferencia = suma.minus(t);
    return err(
      domainError('VALIDACION', diferencia.isNegative() ? `Faltan ${pesos(diferencia.abs())} por pagar` : `Los pagos superan el total en ${pesos(diferencia)}`, {
        campo: 'pagos',
        total: t.toFixed(2),
        pagado: suma.toFixed(2),
      }),
    );
  }
  let cambio = CERO;
  for (const p of pagos) {
    if (p.medio !== 'EFECTIVO') continue;
    const recibido = dinero(dec(p.recibido));
    if (recibido.lt(dec(p.valor))) return err(domainError('VALIDACION', 'Lo recibido en efectivo no cubre su valor', { campo: 'pagos' }));
    cambio = cambio.plus(recibido.minus(dec(p.valor)));
  }
  const credito = pagos.filter((p) => p.medio === 'CREDITO_INTERNO').reduce((s, p) => s.plus(dec(p.valor)), CERO);
  return ok({
    cambio: dinero(cambio).toFixed(2),
    credito: dinero(credito).toFixed(2),
    pendientesConfirmacion: pagos.filter((p) => MEDIOS_PAGO[p.medio].requiereConfirmacion).length,
  });
}

export const estadoConfirmacion = (medio: MedioPago): 'PENDIENTE' | 'NO_REQUIERE' => (MEDIOS_PAGO[medio].requiereConfirmacion ? 'PENDIENTE' : 'NO_REQUIERE');

/** Una venta a crédito siempre lleva factura electrónica (soporte de la cuenta por cobrar). */
export function documentoVenta(elegido: TipoDocumentoVenta, credito: string): Result<TipoDocumentoVenta, DomainError> {
  if (elegido === 'POS' && dec(credito).gt(0)) {
    return err(domainError('VALIDACION', 'Una venta a crédito se factura electrónicamente: elija «Factura electrónica»', { campo: 'tipoDocumento' }));
  }
  return ok(elegido);
}

/** El consumidor final recibe POS electrónico; un cliente identificado, factura electrónica. */
export const documentoSugerido = (consumidorFinal: boolean): TipoDocumentoVenta => (consumidorFinal ? 'POS' : 'ELECTRONICA');

export const tipoNumeracion = (t: TipoDocumentoVenta): 'TIRILLA_POS' | 'FACTURA_ELECTRONICA' => (t === 'POS' ? 'TIRILLA_POS' : 'FACTURA_ELECTRONICA');

/** AAAA-MM-DD + n días (calendario, sin zona horaria). */
export function sumarDiasFecha(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

export const numeroAlistamiento = (n: bigint | number): string => `AL-${String(n).padStart(6, '0')}`;

export interface LineaEntregable {
  readonly productoUnidadId: string;
  readonly sku: string;
  readonly cantidad: string;
  readonly factor: string;
}

/**
 * Cuánto de cada línea (en unidad base) se alista ya. Inmediata y domicilio: todo. Parcial: lo
 * que el cliente indica que se lleva; el resto queda en custodia para retirarlo con vales (RF-15).
 */
export function planEntregas(
  lineas: readonly LineaEntregable[],
  modalidad: ModalidadEntrega,
  entregas: readonly { readonly productoUnidadId: string; readonly cantidad: string }[],
): Result<Map<string, string>, DomainError> {
  const plan = new Map<string, string>();
  if (modalidad !== 'PARCIAL') {
    for (const l of lineas) plan.set(l.productoUnidadId, cantidad(dec(l.cantidad).times(dec(l.factor))).toString());
    return ok(plan);
  }
  for (const l of lineas) plan.set(l.productoUnidadId, '0');
  for (const e of entregas) {
    const l = lineas.find((x) => x.productoUnidadId === e.productoUnidadId);
    if (!l) return err(domainError('VALIDACION', 'Se indicó una entrega de un producto que no está en la venta', { campo: 'entregasAhora' }));
    if (dec(e.cantidad).gt(dec(l.cantidad))) return err(domainError('VALIDACION', `${l.sku}: se lleva más de lo que compra`, { campo: 'entregasAhora', sku: l.sku }));
    plan.set(l.productoUnidadId, cantidad(dec(e.cantidad).times(dec(l.factor))).toString());
  }
  return ok(plan);
}

/** Totales de la venta: suma de las líneas ya liquidadas. */
export function totalesVenta(lineas: readonly { subtotal: string; iva: string }[]) {
  const subtotal = dinero(lineas.reduce((s, l) => s.plus(dec(l.subtotal)), CERO));
  const impuestos = dinero(lineas.reduce((s, l) => s.plus(dec(l.iva)), CERO));
  return { subtotal: subtotal.toFixed(2), impuestos: impuestos.toFixed(2), total: subtotal.plus(impuestos).toFixed(2) };
}

/** Valor descontado sobre el precio de lista (informativo en la factura). */
export function descuentoTotal(lineas: readonly { precioLista: string; cantidad: string; subtotal: string }[]): string {
  const d = lineas.reduce((s, l) => s.plus(dinero(dec(l.precioLista).times(dec(l.cantidad))).minus(dec(l.subtotal))), CERO);
  return dinero(d.isNegative() ? CERO : d).toFixed(2);
}

/** Base gravable e IVA por tarifa, como los exige la tirilla. */
export function ivaPorTarifa(lineas: readonly { ivaPct: string; subtotal: string; iva: string }[]) {
  const m = new Map<string, { base: Decimal; iva: Decimal }>();
  for (const l of lineas) {
    const k = dec(l.ivaPct).toString();
    const a = m.get(k) ?? { base: CERO, iva: CERO };
    m.set(k, { base: a.base.plus(dec(l.subtotal)), iva: a.iva.plus(dec(l.iva)) });
  }
  return [...m.entries()]
    .sort((a, b) => Number(b[0]) - Number(a[0]))
    .map(([tarifa, v]) => ({ tarifa, base: dinero(v.base).toFixed(2), iva: dinero(v.iva).toFixed(2) }));
}