import { CERO, CIEN, type Decimal, type DomainError, type Result, cantidad, dec, dinero, domainError, err, minDecimal, ok } from '@nohemi/domain-core';

export type EstadoOc = 'BORRADOR' | 'APROBADA' | 'RECIBIDA_PARCIAL' | 'RECIBIDA' | 'CERRADA' | 'ANULADA';

export interface LineaParaCalculo {
  /** En empaques de compra. */
  readonly cantidad: string;
  /** Por empaque de compra, antes de impuestos. */
  readonly costoUnitario: string;
  readonly descuentoPct: string;
  /** null = producto excluido o sin impuesto. */
  readonly tarifaPct: string | null;
}

export interface ValoresLinea {
  readonly bruto: Decimal;
  readonly descuento: Decimal;
  readonly subtotal: Decimal;
  readonly impuesto: Decimal;
  readonly total: Decimal;
}

/** Valores de una línea a 2 decimales: el subtotal y el IVA se redondean por línea, como en la factura del proveedor. */
export function valorarLinea(l: LineaParaCalculo): ValoresLinea {
  const bruto = dinero(dec(l.cantidad).times(dec(l.costoUnitario)));
  const descuento = dinero(bruto.times(dec(l.descuentoPct)).div(CIEN));
  const subtotal = bruto.minus(descuento);
  const impuesto = l.tarifaPct === null ? CERO : dinero(subtotal.times(dec(l.tarifaPct)).div(CIEN));
  return { bruto, descuento, subtotal, impuesto, total: subtotal.plus(impuesto) };
}

export function totalesOrden(lineas: readonly LineaParaCalculo[]): { subtotal: Decimal; impuestos: Decimal; total: Decimal } {
  let subtotal = CERO;
  let impuestos = CERO;
  for (const l of lineas) {
    const v = valorarLinea(l);
    subtotal = subtotal.plus(v.subtotal);
    impuestos = impuestos.plus(v.impuesto);
  }
  return { subtotal, impuestos, total: subtotal.plus(impuestos) };
}

/** Empaques de compra → unidad base (10 ROLLO × 100 = 1.000 M), con el límite de 4 decimales del Kardex. */
export function cantidadBase(cantidadCompra: string, factor: string, decimalesUnidad: number): Result<string, DomainError> {
  const base = dec(cantidadCompra).times(dec(factor));
  if (base.decimalPlaces() > Math.min(decimalesUnidad, 4)) {
    return err(domainError('DECIMALES_NO_PERMITIDOS', decimalesUnidad === 0 ? 'La cantidad en unidad base debe ser entera' : `La cantidad en unidad base admite hasta ${decimalesUnidad} decimales`));
  }
  return ok(cantidad(base).toString());
}

/** Avance de recepción ponderado por unidades base (0–100, 1 decimal). */
export function avanceRecepcion(lineas: readonly { cantidadBase: string; recibidaBase: string }[]): string {
  let pedida = CERO;
  let recibida = CERO;
  for (const l of lineas) {
    pedida = pedida.plus(dec(l.cantidadBase));
    // Un sobrante no compensa el faltante de otra línea
    recibida = recibida.plus(minDecimal([dec(l.recibidaBase), dec(l.cantidadBase)]));
  }
  return pedida.isZero() ? '0' : recibida.div(pedida).times(CIEN).toDecimalPlaces(1).toString();
}

// — Ciclo de vida (la base de datos lo refuerza con nh_orden_compra_transicion) —

export const ESTADOS_ABIERTOS: readonly EstadoOc[] = ['APROBADA', 'RECIBIDA_PARCIAL'];

const nombre: Record<EstadoOc, string> = {
  BORRADOR: 'en borrador',
  APROBADA: 'aprobada',
  RECIBIDA_PARCIAL: 'recibida parcialmente',
  RECIBIDA: 'recibida',
  CERRADA: 'cerrada',
  ANULADA: 'anulada',
};
const invalida = (accion: string, e: EstadoOc) => err(domainError('TRANSICION_INVALIDA', `No se puede ${accion} una OC ${nombre[e]}`));

export function validarEdicion(e: EstadoOc): Result<void, DomainError> {
  return e === 'BORRADOR' ? ok(undefined) : invalida('editar', e);
}

/** SoD: quien crea la OC no la aprueba (también lo exige `oc_sod_chk`). */
export function validarAprobacion(e: EstadoOc, creadaPorId: string, usuarioId: string): Result<void, DomainError> {
  if (e !== 'BORRADOR') return invalida('aprobar', e);
  if (creadaPorId === usuarioId) return err(domainError('SOD', 'Quien elabora la orden de compra no puede aprobarla: debe hacerlo otro gerente'));
  return ok(undefined);
}

export function validarAnulacion(e: EstadoOc, recepciones: number): Result<void, DomainError> {
  if (e !== 'BORRADOR' && e !== 'APROBADA') return invalida('anular', e);
  if (recepciones > 0) return err(domainError('TRANSICION_INVALIDA', 'La OC ya tiene mercancía recibida: cierre el saldo pendiente en lugar de anularla'));
  return ok(undefined);
}

/** Cierra el saldo que el proveedor ya no entregará (deja de esperarse en bodega). */
export function validarCierre(e: EstadoOc): Result<void, DomainError> {
  return ESTADOS_ABIERTOS.includes(e) ? ok(undefined) : invalida('cerrar', e);
}