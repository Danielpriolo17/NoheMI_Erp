import DecimalBase from 'decimal.js';

/**
 * Instancia aislada de decimal.js: nunca usar `number` para dinero o cantidades.
 * Redondeo HALF_UP (comercial) y precisión holgada para cadenas de conversiones.
 */
export const Decimal = DecimalBase.clone({
  precision: 40,
  rounding: DecimalBase.ROUND_HALF_UP,
  toExpNeg: -30,
  toExpPos: 40,
});
export type Decimal = InstanceType<typeof Decimal>;
export type DecimalInput = Decimal | string | number;

/** Escalas alineadas con las columnas NUMERIC de PostgreSQL. */
export const ESCALA = {
  CANTIDAD: 4, // NUMERIC(18,4)
  FACTOR: 6, // NUMERIC(18,6)
  COSTO_UNITARIO: 6, // NUMERIC(18,6)
  DINERO: 2, // NUMERIC(18,2)
  PORCENTAJE: 4,
} as const;

export const dec = (v: DecimalInput): Decimal => new Decimal(v);
export const CERO = new Decimal(0);
export const CIEN = new Decimal(100);

export const redondear = (v: DecimalInput, escala: number): Decimal =>
  new Decimal(v).toDecimalPlaces(escala, Decimal.ROUND_HALF_UP);

export const cantidad = (v: DecimalInput): Decimal => redondear(v, ESCALA.CANTIDAD);
export const dinero = (v: DecimalInput): Decimal => redondear(v, ESCALA.DINERO);
export const costoUnitario = (v: DecimalInput): Decimal => redondear(v, ESCALA.COSTO_UNITARIO);

export const minDecimal = (valores: readonly Decimal[]): Decimal => {
  if (valores.length === 0) throw new RangeError('minDecimal requiere al menos un valor');
  return Decimal.min(...valores);
};
