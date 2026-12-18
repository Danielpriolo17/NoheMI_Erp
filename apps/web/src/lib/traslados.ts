import type { BadgeTono } from '@nohemi/ui';
import type { EstadoTraslado } from '@nohemi/contracts';

export const ESTADOS_TRASLADO: Readonly<Record<EstadoTraslado, { etiqueta: string; tono: BadgeTono }>> = {
  EN_TRANSITO: { etiqueta: 'En tránsito', tono: 'primario' },
  RECIBIDO: { etiqueta: 'Recibido', tono: 'exito' },
  RECIBIDO_CON_DIFERENCIA: { etiqueta: 'Con faltantes', tono: 'alerta' },
  ANULADO: { etiqueta: 'Anulado', tono: 'neutro' },
};

export const ESTADOS_INVESTIGACION: Readonly<Record<'PENDIENTE' | 'APROBADO' | 'RECHAZADO' | 'ANULADO', { etiqueta: string; tono: BadgeTono }>> = {
  PENDIENTE: { etiqueta: 'En investigación', tono: 'alerta' },
  APROBADO: { etiqueta: 'Cargo al responsable', tono: 'peligro' },
  RECHAZADO: { etiqueta: 'Encontrado', tono: 'exito' },
  ANULADO: { etiqueta: 'Anulado', tono: 'neutro' },
};

/** "vence en 5 h" · "venció hace 2 d" — tiempo frente al límite de confirmación. */
export function tiempoLimite(limiteIso: string, ahora = Date.now()): string {
  const ms = new Date(limiteIso).getTime() - ahora;
  const horas = Math.abs(ms) / 3_600_000;
  const texto = horas < 1 ? `${Math.max(1, Math.round(horas * 60))} min` : horas < 48 ? `${Math.round(horas)} h` : `${Math.round(horas / 24)} d`;
  return ms >= 0 ? `vence en ${texto}` : `venció hace ${texto}`;
}

export const claveBorradorTraslado = (id: string) => `nohemi:traslado:${id}`;