import { CIEN, type DecimalInput, dec } from './decimal';
import { type DomainError, domainError } from './errors';
import { type Result, err, ok } from './result';

export interface AcumuladoMerma {
  /** Salidas (no merma) del SKU en el mes, en unidad base. */
  readonly salidasMes: DecimalInput;
  /** Merma de corte ya registrada en el mes. */
  readonly mermaMes: DecimalInput;
  readonly umbralSuperado: boolean;
}

/**
 * CB-05: la merma técnica de corte se admite hasta `topePct` sobre las salidas del
 * mes. Superado el umbral se bloquean los ajustes automáticos y se notifica a
 * auditoría. Espejo del trigger `nh_kardex_merma` (defensa en profundidad).
 */
export function evaluarMermaCorte(
  acumulado: AcumuladoMerma,
  nuevaMerma: DecimalInput,
  topePct: DecimalInput,
): Result<{ readonly porcentajeResultante: string }, DomainError> {
  const salidas = dec(acumulado.salidasMes);
  const nueva = dec(nuevaMerma);
  if (nueva.lte(0)) return err(domainError('VALIDACION', 'La merma debe ser mayor que cero'));
  if (acumulado.umbralSuperado) {
    return err(domainError('MERMA_EXCEDIDA', 'El SKU ya superó el tope de merma del mes: requiere revisión de auditoría'));
  }
  if (salidas.lte(0)) {
    return err(domainError('MERMA_EXCEDIDA', 'Merma sin ventas en el periodo: requiere revisión de auditoría'));
  }
  const pct = dec(acumulado.mermaMes).plus(nueva).div(salidas).times(CIEN);
  if (pct.gt(dec(topePct))) {
    return err(
      domainError('MERMA_EXCEDIDA', `La merma acumulada (${pct.toFixed(2).replace('.', ',')} %) supera el tope de ${dec(topePct).toFixed(2).replace('.', ',')} %`, {
        porcentaje: pct.toFixed(4),
        tope: dec(topePct).toFixed(2),
      }),
    );
  }
  return ok({ porcentajeResultante: pct.toFixed(4) });
}