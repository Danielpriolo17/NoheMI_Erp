import { CERO, Decimal, ESCALA, type DecimalInput, costoUnitario, dec, dinero } from './decimal';
import { type DomainError, domainError } from './errors';
import { prorratear } from './prorrateo';
import { type Result, err, ok } from './result';

export interface Existencia {
  /** Existencia propia valorizada (disponible + reservado), en unidad base. */
  readonly cantidad: DecimalInput;
  /** Costo Promedio Ponderado vigente por unidad base. */
  readonly cpp: DecimalInput;
}

export interface Entrada {
  readonly cantidadBase: DecimalInput;
  readonly costoUnitarioBase: DecimalInput;
}

/**
 * Recalcula el CPP tras una ENTRADA valorizada (compra con flete prorrateado).
 * CPP' = (Q·CPP + q·c) / (Q + q). Las salidas NO modifican el CPP.
 */
export function recalcularCpp(existencia: Existencia, entrada: Entrada): Result<Decimal, DomainError> {
  const Q = dec(existencia.cantidad);
  const cpp = dec(existencia.cpp);
  const q = dec(entrada.cantidadBase);
  const c = dec(entrada.costoUnitarioBase);
  if (Q.isNegative() || cpp.isNegative()) return err(domainError('INVARIANTE_INVENTARIO', 'Existencia o CPP negativos'));
  if (q.lte(0) || c.isNegative()) return err(domainError('VALIDACION', 'Entrada con cantidad o costo inválido'));
  const total = Q.plus(q);
  return ok(costoUnitario(Q.times(cpp).plus(q.times(c)).div(total)));
}

/** Costo total de una salida al CPP vigente (venta, merma, traslado). */
export function costoSalida(cantidadBase: DecimalInput, cpp: DecimalInput): Decimal {
  return dinero(dec(cantidadBase).times(dec(cpp)));
}

export interface LineaRecepcion<K extends string = string> {
  readonly clave: K;
  readonly cantidadBase: DecimalInput;
  /** Valor de la línea antes de gastos (cantidad × costo de la OC, neto de descuentos). */
  readonly valorLinea: DecimalInput;
}

/**
 * RF-08: prorratea flete + seguro de compra sobre el VALOR de cada línea y
 * devuelve el costo unitario base resultante por línea (con gastos incluidos).
 */
export function costearRecepcion<K extends string>(
  lineas: readonly LineaRecepcion<K>[],
  flete: DecimalInput,
  seguro: DecimalInput,
): Result<Map<K, Decimal>, DomainError> {
  const gastos = dec(flete).plus(dec(seguro));
  if (gastos.isNegative()) return err(domainError('VALIDACION', 'Flete o seguro negativos'));
  if (lineas.some((l) => dec(l.cantidadBase).lte(0))) return err(domainError('VALIDACION', 'Línea de recepción sin cantidad'));

  const reparto = gastos.isZero()
    ? ok(new Map<K, Decimal>(lineas.map((l) => [l.clave, CERO])))
    : prorratear(gastos, lineas.map((l) => ({ clave: l.clave, peso: l.valorLinea })), ESCALA.DINERO);
  if (!reparto.ok) return reparto;

  const costos = new Map<K, Decimal>();
  for (const l of lineas) {
    const gasto = reparto.value.get(l.clave) ?? CERO;
    costos.set(l.clave, costoUnitario(dec(l.valorLinea).plus(gasto).div(dec(l.cantidadBase))));
  }
  return ok(costos);
}

/** RF-08: alerta si el nuevo costo erosiona el margen mínimo sobre el precio vigente. */
export function erosionaMargen(precioVentaBase: DecimalInput, nuevoCpp: DecimalInput, margenMinimoPct: DecimalInput): boolean {
  const minimo = dec(nuevoCpp).times(new Decimal(1).plus(dec(margenMinimoPct).div(100)));
  return dec(precioVentaBase).lt(minimo);
}
