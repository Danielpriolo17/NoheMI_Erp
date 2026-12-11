import type { EstadoAjuste, MotivoAjuste } from '@nohemi/contracts';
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