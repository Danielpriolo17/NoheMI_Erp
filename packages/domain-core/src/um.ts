import { CERO, Decimal, ESCALA, type DecimalInput, dec } from './decimal';
import { type DomainError, domainError } from './errors';
import { type Result, err, ok } from './result';

/**
 * Unidad habilitada para un SKU (RF-06). `factorABase` indica cuántas unidades
 * base contiene: ROLLO de 100 m ⇒ 100; METRO ⇒ 1; CAJA de 500 u ⇒ 500.
 */
export interface UnidadProducto {
  readonly codigo: string;
  readonly factorABase: DecimalInput;
  readonly decimalesPermitidos: number;
  readonly esVenta: boolean;
  readonly esCompra: boolean;
}

export type UsoUnidad = 'VENTA' | 'COMPRA';

/** Convierte una cantidad capturada en la UM indicada a la unidad base del Kardex. */
export function aUnidadBase(
  cantidad: DecimalInput,
  unidad: UnidadProducto,
  uso: UsoUnidad,
): Result<Decimal, DomainError> {
  const q = dec(cantidad);
  const factor = dec(unidad.factorABase);
  if (!factor.isFinite() || factor.lte(0)) {
    return err(domainError('VALIDACION', `Factor de conversión inválido para ${unidad.codigo}`));
  }
  if ((uso === 'VENTA' && !unidad.esVenta) || (uso === 'COMPRA' && !unidad.esCompra)) {
    return err(domainError('UM_NO_HABILITADA', `La unidad ${unidad.codigo} no está habilitada para ${uso.toLowerCase()}`, { unidad: unidad.codigo }));
  }
  if (!q.isFinite() || q.lte(0)) {
    return err(domainError('VALIDACION', 'La cantidad debe ser mayor que cero'));
  }
  if (q.decimalPlaces() > unidad.decimalesPermitidos) {
    return err(
      domainError('DECIMALES_NO_PERMITIDOS', `${unidad.codigo} admite máximo ${unidad.decimalesPermitidos} decimales`, {
        unidad: unidad.codigo,
        maximo: unidad.decimalesPermitidos,
      }),
    );
  }
  const base = q.times(factor);
  if (base.decimalPlaces() > ESCALA.CANTIDAD) {
    return err(domainError('DECIMALES_NO_PERMITIDOS', 'La conversión excede la precisión de 4 decimales de la unidad base'));
  }
  return ok(base);
}

/** Expresa una cantidad base en otra UM (para mostrar o para notas crédito por UM de venta). */
export function desdeUnidadBase(cantidadBase: DecimalInput, unidad: UnidadProducto): Decimal {
  return dec(cantidadBase).div(dec(unidad.factorABase)).toDecimalPlaces(ESCALA.CANTIDAD, Decimal.ROUND_HALF_UP);
}

export interface ParteEmpaque {
  readonly codigo: string;
  readonly cantidad: Decimal;
}

/**
 * Saldo expresado simultáneamente en empaques equivalentes (RF-06, salida):
 * 1.234,5 m con ROLLO(100) y M(1) ⇒ 12 ROLLO + 34,5 M.
 * La unidad de factor 1 (base) absorbe el residuo con decimales.
 */
export function expresarEnEmpaques(cantidadBase: DecimalInput, unidades: readonly UnidadProducto[]): ParteEmpaque[] {
  let restante = dec(cantidadBase);
  const ordenadas = [...unidades].sort((a, b) => dec(b.factorABase).comparedTo(dec(a.factorABase)));
  const partes: ParteEmpaque[] = [];
  for (const u of ordenadas) {
    const factor = dec(u.factorABase);
    const esBase = factor.eq(1);
    const q = esBase ? restante : restante.div(factor).floor();
    if (q.gt(0)) {
      partes.push({ codigo: u.codigo, cantidad: q });
      restante = restante.minus(q.times(factor));
    }
  }
  if (restante.gt(CERO)) partes.push({ codigo: 'BASE', cantidad: restante });
  return partes;
}
