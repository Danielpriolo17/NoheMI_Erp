import { CERO, Decimal, ESCALA, type DecimalInput, dec } from './decimal';
import { type DomainError, domainError } from './errors';
import { type Result, err, ok } from './result';

export interface Participacion<K extends string = string> {
  readonly clave: K;
  readonly peso: DecimalInput;
}

/**
 * Reparte `total` entre participantes proporcionalmente a su peso, a una escala
 * dada, garantizando que la suma de las partes sea EXACTAMENTE el total
 * (método del mayor residuo). Se usa para fletes/seguros de compra (RF-08),
 * precio de kits (RF-07) y descuentos globales.
 */
export function prorratear<K extends string>(
  total: DecimalInput,
  participantes: readonly Participacion<K>[],
  escala: number = ESCALA.DINERO,
): Result<Map<K, Decimal>, DomainError> {
  const t = dec(total);
  if (participantes.length === 0) return err(domainError('VALIDACION', 'Prorrateo sin participantes'));
  const pesos = participantes.map((p) => dec(p.peso));
  if (pesos.some((p) => p.isNegative())) return err(domainError('VALIDACION', 'Pesos de prorrateo negativos'));
  const sumaPesos = pesos.reduce((a, b) => a.plus(b), CERO);
  if (sumaPesos.isZero()) return err(domainError('VALIDACION', 'La suma de pesos del prorrateo es cero'));

  const unidad = new Decimal(10).pow(-escala);
  const exactas = pesos.map((p) => t.times(p).div(sumaPesos));
  const base = exactas.map((x) => x.toDecimalPlaces(escala, Decimal.ROUND_DOWN));
  let restante = t.minus(base.reduce((a, b) => a.plus(b), CERO));

  // Asigna las unidades restantes a los mayores residuos (desempate estable por orden)
  const orden = exactas
    .map((x, i) => ({ i, residuo: x.minus(base[i] as Decimal) }))
    .sort((a, b) => b.residuo.comparedTo(a.residuo) || a.i - b.i);
  const partes = [...base];
  for (const { i } of orden) {
    if (restante.lt(unidad)) break;
    partes[i] = (partes[i] as Decimal).plus(unidad);
    restante = restante.minus(unidad);
  }

  const resultado = new Map<K, Decimal>();
  participantes.forEach((p, i) => resultado.set(p.clave, partes[i] as Decimal));
  return ok(resultado);
}
