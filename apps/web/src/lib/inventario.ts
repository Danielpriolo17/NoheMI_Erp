import type { EstadoAjuste, EstadoSerie, MotivoAjuste, NivelStock } from '@nohemi/contracts';
import type { BadgeTono } from '@nohemi/ui';

export const ESTADOS_AJUSTE: Readonly<Record<EstadoAjuste, { etiqueta: string; tono: BadgeTono }>> = {
  PENDIENTE: { etiqueta: 'Pendiente', tono: 'alerta' },
  APROBADO: { etiqueta: 'Aprobado', tono: 'exito' },
  RECHAZADO: { etiqueta: 'Rechazado', tono: 'peligro' },
  ANULADO: { etiqueta: 'Anulado', tono: 'neutro' },
};

/** Ayuda de cada motivo para quien propone. */
export const AYUDA_MOTIVO: Readonly<Record<MotivoAjuste, string>> = {
  INVENTARIO_INICIAL: 'Saldos de arranque contados físicamente. Solo entradas, una vez por producto y bodega.',
  ERROR_DIGITACION: 'Corrige un registro equivocado. Admite entradas y salidas.',
  MERMA: 'Producto deteriorado o vencido que ya no se puede vender. Solo salidas.',
  ROTURA: 'Mercancía rota o averiada. Se registra en el Kardex como avería.',
  ROBO: 'Faltante por robo o pérdida. Solo salidas.',
};

const cantidad = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 4 });
const costo = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0, maximumFractionDigits: 2 });
const fechaHora = new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });

/** "1484.5" → "1.484,5" */
export const formatoCantidadInv = (v: string | number): string => cantidad.format(Number(v));
/** Costo unitario con hasta 2 decimales: "2596.806387" → "$ 2.596,81" */
export const formatoCosto = (v: string | number): string => costo.format(Number(v));
/** ISO → "10/12/2026 14:35" */
export const formatoFechaHora = (iso: string): string => fechaHora.format(new Date(iso)).replace(',', '');

/** Ruta del Kardex de un producto (opcionalmente filtrado por bodega). */
export const rutaKardex = (productoId: string, bodegaId?: string): string =>
  `/inventario/kardex?producto=${productoId}${bodegaId ? `&bodega=${bodegaId}` : ''}`;

/** Nivel de stock frente a los parámetros de la bodega (RF-09). */
export const NIVELES_STOCK: Readonly<Record<NivelStock, { etiqueta: string; tono: BadgeTono }>> = {
  AGOTADO: { etiqueta: 'Agotado', tono: 'peligro' },
  BAJO_MINIMO: { etiqueta: 'Bajo el mínimo', tono: 'peligro' },
  REORDEN: { etiqueta: 'Reordenar', tono: 'alerta' },
  SOBRE_MAXIMO: { etiqueta: 'Sobre el máximo', tono: 'primario' },
  NORMAL: { etiqueta: 'Normal', tono: 'exito' },
  SIN_PARAMETROS: { etiqueta: 'Sin parámetros', tono: 'neutro' },
};

/**
 * Nivel visible en la ficha del producto, sin historia de consumo: el punto de reorden
 * (que sí la usa) solo se calcula en el tablero de sugerencias.
 */
export function nivelSinConsumo(p: { stockMinimo: string; stockMaximo: string; disponible: string; fisico: string }): NivelStock {
  const [min, max, disp, fis] = [Number(p.stockMinimo), Number(p.stockMaximo), Number(p.disponible), Number(p.fisico)];
  if (min <= 0 && max <= 0) return 'SIN_PARAMETROS';
  if (max > 0 && fis > max) return 'SOBRE_MAXIMO';
  if (disp <= 0) return 'AGOTADO';
  if (min > 0 && disp <= min) return 'BAJO_MINIMO';
  return 'NORMAL';
}

export const TONO_ESTADO_SERIE: Readonly<Record<EstadoSerie, BadgeTono>> = {
  EN_STOCK: 'exito',
  VENDIDA: 'primario',
  EN_CUSTODIA: 'alerta',
  ENTREGADA: 'primario',
  DEVUELTA: 'alerta',
  EN_GARANTIA: 'alerta',
  DADA_DE_BAJA: 'peligro',
};

/** Documento que originó un movimiento de serie. */
export const NOMBRES_DOCUMENTO: Readonly<Record<string, string>> = {
  AJUSTE: 'Ajuste de inventario',
  COMPRA: 'Recepción de compra',
  TRASLADO: 'Traslado',
  VENTA: 'Venta',
  DEVOLUCION: 'Devolución',
  GARANTIA: 'Garantía',
};

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
/** 202612 → "diciembre de 2026" */
export const nombrePeriodo = (p: number): string => `${MESES[(p % 100) - 1] ?? ''} de ${Math.floor(p / 100)}`;
/** 202612 → 202611 */
export const periodoAnterior = (p: number): number => (p % 100 === 1 ? p - 89 : p - 1);
export const periodoSiguiente = (p: number): number => (p % 100 === 12 ? p + 89 : p + 1);

const fecha = new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });
/** "2027-12-11" → "11/12/2027" (fechas sin hora, sin desfase de zona) */
export const formatoFechaSimple = (iso: string): string => fecha.format(new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso));