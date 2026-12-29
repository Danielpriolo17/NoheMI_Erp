import type { EstadoPreventa } from '@nohemi/contracts';
import type { BadgeTono } from '@nohemi/ui';

/** Estado visible de la preventa: etiqueta y tono. */
export const ESTADOS_PREVENTA: Readonly<Record<EstadoPreventa, { etiqueta: string; tono: BadgeTono }>> = {
  ABIERTA: { etiqueta: 'Espera cobro', tono: 'primario' },
  COBRADA: { etiqueta: 'Cobrada', tono: 'exito' },
  ANULADA: { etiqueta: 'Anulada', tono: 'neutro' },
  VENCIDA: { etiqueta: 'Vencida', tono: 'peligro' },
};

const hora = new Intl.DateTimeFormat('es-CO', { hour: 'numeric', minute: '2-digit' });

/** Tiempo que le queda al ticket: «vence en 3 h 20 min (4:30 p. m.)». */
export function vencimientoTicket(expiraEn: string, ahora = Date.now()): string {
  const minutos = Math.round((new Date(expiraEn).getTime() - ahora) / 60_000);
  if (minutos <= 0) return 'vencido';
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  const plazo = h > 0 ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`;
  return `vence en ${plazo} (${hora.format(new Date(expiraEn))})`;
}

/** Lo que entrega el lector al escanear el ticket: PV00000123 (tolera minúsculas y espacios). */
export const pareceTicket = (texto: string): boolean => /^PV\d{8}$/i.test(texto.trim());