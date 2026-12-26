import type { EstadoCreditoCodigo } from '@nohemi/contracts';
import type { BadgeTono } from '@nohemi/ui';

/** Estado del cupo de crédito: etiqueta corta y tono para badges y barras. */
export const ESTADOS_CREDITO: Readonly<Record<EstadoCreditoCodigo, { etiqueta: string; tono: BadgeTono; ayuda: string }>> = {
  CONTADO: { etiqueta: 'Contado', tono: 'neutro', ayuda: 'Sin cupo de crédito: paga de contado' },
  DISPONIBLE: { etiqueta: 'Crédito disponible', tono: 'exito', ayuda: 'Puede comprar a crédito hasta el disponible' },
  AGOTADO: { etiqueta: 'Cupo agotado', tono: 'alerta', ayuda: 'La cartera pendiente ocupa todo el cupo' },
  BLOQUEADO_MORA: { etiqueta: 'Bloqueado por mora', tono: 'peligro', ayuda: 'Facturas vencidas más allá de los días de gracia' },
  BLOQUEADO_MANUAL: { etiqueta: 'Crédito suspendido', tono: 'peligro', ayuda: 'Cartera suspendió el crédito' },
  INACTIVO: { etiqueta: 'Inactivo', tono: 'neutro', ayuda: 'El cliente no puede comprar' },
};

/** Porcentaje del cupo usado (0–100, acotado) para la barra de uso. */
export function usoCupo(cupo: string, utilizado: string): number {
  const c = Number(cupo);
  if (!(c > 0)) return 0;
  return Math.min(100, Math.max(0, (Number(utilizado) / c) * 100));
}

/** Teléfono para enlace tel: sin espacios ni guiones. */
export const enlaceTelefono = (t: string): string => `tel:${t.replace(/[^\d+]/g, '')}`;

/** Enlace a Google Maps con las coordenadas de la obra. */
export const enlaceMapa = (latitud: string, longitud: string): string => `https://www.google.com/maps/search/?api=1&query=${latitud},${longitud}`;