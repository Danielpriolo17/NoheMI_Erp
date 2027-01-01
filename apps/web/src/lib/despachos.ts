import type { EntregaDomicilio, EstadoRuta } from '@nohemi/contracts';
import type { BadgeTono } from '@nohemi/ui';

/** Estado visible de la planilla de ruta (RF-16). */
export const ESTADOS_RUTA: Readonly<Record<EstadoRuta, { etiqueta: string; tono: BadgeTono }>> = {
  PLANEADA: { etiqueta: 'Planeada', tono: 'alerta' },
  EN_CARGUE: { etiqueta: 'En cargue', tono: 'primario' },
  EN_RUTA: { etiqueta: 'En camino', tono: 'primario' },
  FINALIZADA: { etiqueta: 'Finalizada', tono: 'exito' },
  ANULADA: { etiqueta: 'Anulada', tono: 'neutro' },
};

/** Estado de una entrega a domicilio en el ciclo RF-16. */
export const ESTADOS_ENTREGA: Readonly<Record<string, { etiqueta: string; tono: BadgeTono }>> = {
  PENDIENTE: { etiqueta: 'Pendiente de alistamiento', tono: 'alerta' },
  EN_ALISTAMIENTO: { etiqueta: 'En alistamiento', tono: 'primario' },
  CARGADO: { etiqueta: 'Lista para cargar', tono: 'exito' },
  EN_RUTA: { etiqueta: 'En camino', tono: 'primario' },
  ENTREGADO: { etiqueta: 'Entregada', tono: 'exito' },
  ENTREGA_PARCIAL: { etiqueta: 'Entrega parcial', tono: 'alerta' },
  RECHAZADO: { etiqueta: 'Rechazada', tono: 'peligro' },
  ANULADO: { etiqueta: 'Anulada', tono: 'neutro' },
};

const kg = new Intl.NumberFormat('es-CO', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const m3 = new Intl.NumberFormat('es-CO', { minimumFractionDigits: 0, maximumFractionDigits: 3 });
export const formatoKg = (v: string | number): string => `${kg.format(Number(v))} kg`;
export const formatoM3 = (v: string | number): string => `${m3.format(Number(v))} m³`;

export interface Carga {
  readonly pesoKg: number;
  readonly volumenM3: number;
}

export const sumar = (entregas: readonly { pesoKg: string; volumenM3: string }[]): Carga =>
  entregas.reduce((a, e) => ({ pesoKg: a.pesoKg + Number(e.pesoKg), volumenM3: a.volumenM3 + Number(e.volumenM3) }), { pesoKg: 0, volumenM3: 0 });

/** Ocupación del vehículo (0–100+ %), por peso y por volumen. */
export function ocupacion(c: Carga, v: { capacidadKg: string; capacidadM3: string } | undefined) {
  if (!v) return { kg: 0, m3: 0, excede: false };
  const pk = (c.pesoKg / Number(v.capacidadKg)) * 100;
  const pm = (c.volumenM3 / Number(v.capacidadM3)) * 100;
  // Redondeo a centésimas para no marcar como excedido un 100,0001 % de punto flotante
  const excede = Math.round(c.pesoKg * 100) > Math.round(Number(v.capacidadKg) * 100) || Math.round(c.volumenM3 * 1000) > Math.round(Number(v.capacidadM3) * 1000);
  return { kg: pk, m3: pm, excede };
}

/**
 * Sugerencia de carga: a lo ya elegido le suma, de la más antigua a la más reciente, cada entrega
 * que todavía cabe en peso y en volumen.
 */
export function sugerirCarga(disponibles: readonly EntregaDomicilio[], elegidas: readonly string[], v: { capacidadKg: string; capacidadM3: string }): string[] {
  const set = new Set(elegidas);
  let c = sumar(disponibles.filter((e) => set.has(e.salidaId)));
  const capKg = Number(v.capacidadKg);
  const capM3 = Number(v.capacidadM3);
  for (const e of [...disponibles].sort((a, b) => a.creadoEn.localeCompare(b.creadoEn))) {
    if (set.has(e.salidaId)) continue;
    const kgN = c.pesoKg + Number(e.pesoKg);
    const m3N = c.volumenM3 + Number(e.volumenM3);
    if (Math.round(kgN * 100) <= Math.round(capKg * 100) && Math.round(m3N * 1000) <= Math.round(capM3 * 1000)) {
      set.add(e.salidaId);
      c = { pesoKg: kgN, volumenM3: m3N };
    }
  }
  return disponibles.filter((e) => set.has(e.salidaId)).map((e) => e.salidaId);
}

/** Fecha local de hoy (AAAA-MM-DD) en Colombia. */
export const hoyLocal = (): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());

/** Enlace a Google Maps de la dirección de la obra. */
export const enlaceMapa = (d: { direccion: string; ciudad: string | null }): string =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([d.direccion, d.ciudad, 'Colombia'].filter(Boolean).join(', '))}`;