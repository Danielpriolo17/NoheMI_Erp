import type { EstadoAlistamiento, EstadoOrdenSalida, OrdenSalidaVista } from '@nohemi/contracts';
import type { BadgeTono } from '@nohemi/ui';

/** Estado visible de la orden de alistamiento. */
export const ESTADOS_ALISTAMIENTO: Readonly<Record<EstadoAlistamiento, { etiqueta: string; tono: BadgeTono }>> = {
  PENDIENTE: { etiqueta: 'Por alistar', tono: 'alerta' },
  EN_ALISTAMIENTO: { etiqueta: 'Alistando', tono: 'primario' },
  ALISTADA: { etiqueta: 'Alistada', tono: 'exito' },
  CON_FALTANTE: { etiqueta: 'Con faltante', tono: 'peligro' },
  ANULADA: { etiqueta: 'Anulada', tono: 'neutro' },
};

export const ESTADOS_SALIDA: Readonly<Record<EstadoOrdenSalida, { etiqueta: string; tono: BadgeTono }>> = {
  PENDIENTE_ALISTAMIENTO: { etiqueta: 'Por alistar', tono: 'alerta' },
  EN_ALISTAMIENTO: { etiqueta: 'Alistando', tono: 'primario' },
  CARGADO: { etiqueta: 'Lista para salir', tono: 'primario' },
  EN_RUTA: { etiqueta: 'En ruta', tono: 'primario' },
  ENTREGADO: { etiqueta: 'Entregada', tono: 'exito' },
  ENTREGA_PARCIAL: { etiqueta: 'Entrega parcial', tono: 'alerta' },
  RECHAZADO: { etiqueta: 'Rechazada', tono: 'peligro' },
  ANULADO: { etiqueta: 'Anulada', tono: 'neutro' },
};

export const TIPOS_SALIDA: Readonly<Record<OrdenSalidaVista['tipo'], string>> = {
  RETIRO_INMEDIATO: 'Retiro en mostrador',
  RETIRO_PARCIAL: 'Retiro parcial (vale)',
  DOMICILIO: 'Domicilio',
};

export const MODALIDADES: Readonly<Record<'INMEDIATA' | 'DOMICILIO' | 'PARCIAL', string>> = {
  INMEDIATA: 'Se lleva ya',
  DOMICILIO: 'Domicilio',
  PARCIAL: 'Entrega parcial',
};

/** Lo que escribe el lector de portería: OS000123-XXXXXXXXXXXXXXXX (tolera minúsculas y espacios). */
export const normalizarCodigoSalida = (texto: string): string => texto.trim().toUpperCase().replace(/\s/g, '');
export const pareceCodigoSalida = (texto: string): boolean => /^OS\d{6,}-[A-Z2-7]{16}$/.test(normalizarCodigoSalida(texto));

/** Minutos desde un instante: «hace 12 min», «hace 2 h 5 min». */
export function hace(iso: string, ahora = Date.now()): string {
  const min = Math.max(0, Math.round((ahora - new Date(iso).getTime()) / 60_000));
  if (min < 1) return 'ahora';
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return `hace ${h} h${min % 60 ? ` ${min % 60} min` : ''}`;
  return `hace ${Math.floor(h / 24)} días`;
}

// — Firma digital del vale —

export type Punto = readonly [number, number];
export const ANCHO_FIRMA = 400;
export const ALTO_FIRMA = 150;

/** Trazos de la firma a un path SVG compacto en coordenadas enteras del recuadro. */
export function trazoSvg(trazos: readonly (readonly Punto[])[]): string {
  return trazos
    .filter((t) => t.length > 0)
    .map((t) => {
      const [x0, y0] = t[0] as Punto;
      const resto = t.slice(1).map(([x, y]) => `${Math.round(x)},${Math.round(y)}`);
      // Un toque sin movimiento se dibuja como un punto
      return `M${Math.round(x0)},${Math.round(y0)} L${resto.length ? resto.join(' ') : `${Math.round(x0) + 1},${Math.round(y0)}`}`;
    })
    .join(' ');
}

/** Puntos registrados: una firma de verdad necesita algo más que un toque. */
export const puntosFirma = (trazos: readonly (readonly Punto[])[]): number => trazos.reduce((n, t) => n + t.length, 0);