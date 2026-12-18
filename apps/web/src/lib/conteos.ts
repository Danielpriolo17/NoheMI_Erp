import type { BadgeTono } from '@nohemi/ui';
import type { ClaseAbc, ConteoDetalle, EstadoConteo, LineaConteoCiclico } from '@nohemi/contracts';

export const ESTADOS_CONTEO: Readonly<Record<EstadoConteo, { etiqueta: string; tono: BadgeTono }>> = {
  EN_CONTEO: { etiqueta: 'En conteo', tono: 'primario' },
  EN_RECONTEO: { etiqueta: 'En reconteo', tono: 'alerta' },
  PENDIENTE_APROBACION: { etiqueta: 'Por aprobar', tono: 'alerta' },
  APROBADO: { etiqueta: 'Aprobado', tono: 'exito' },
  ANULADO: { etiqueta: 'Anulado', tono: 'neutro' },
};

export const TONO_CLASE: Readonly<Record<ClaseAbc, BadgeTono>> = { A: 'peligro', B: 'alerta', C: 'neutro' };

export const contando = (estado: EstadoConteo) => estado === 'EN_CONTEO' || estado === 'EN_RECONTEO';

/** Líneas que tocan en la ronda en curso: todas en el primer conteo, las marcadas en el reconteo. */
export const lineasDeRonda = (c: Pick<ConteoDetalle, 'estado' | 'lineasDetalle'>): LineaConteoCiclico[] =>
  c.estado === 'EN_RECONTEO' ? c.lineasDetalle.filter((l) => l.requiereReconteo) : c.lineasDetalle;

/** Lo contado en la ronda en curso (null = aún sin contar). */
export const contadoEnRonda = (estado: EstadoConteo, l: LineaConteoCiclico) => (estado === 'EN_RECONTEO' ? l.conteo2 : (l.conteo1 ?? null));

/** Una línea tiene faltante (exige motivo) o solo sobrante (error de digitación). */
export function tipoDiferencia(l: LineaConteoCiclico): 'FALTANTE' | 'SOBRANTE' | 'NINGUNA' {
  if (l.producto.controlaSerie) {
    if ((l.seriesFaltantes?.length ?? 0) > 0) return 'FALTANTE';
    if ((l.seriesSobrantes?.length ?? 0) > 0) return 'SOBRANTE';
    return 'NINGUNA';
  }
  const d = Number(l.diferencia ?? 0);
  return d < 0 ? 'FALTANTE' : d > 0 ? 'SOBRANTE' : 'NINGUNA';
}

/** Ronda «1/2» para títulos y botones. */
export const nombreRonda = (estado: EstadoConteo) => (estado === 'EN_RECONTEO' ? 'reconteo' : 'conteo');