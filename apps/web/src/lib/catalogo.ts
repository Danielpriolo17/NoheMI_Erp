import type { BadgeTono } from '@nohemi/ui';
import type { EstadoProducto } from '@nohemi/contracts';

export const ESTADOS_PRODUCTO: Readonly<Record<EstadoProducto, { etiqueta: string; tono: BadgeTono }>> = {
  ACTIVO: { etiqueta: 'Activo', tono: 'exito' },
  INACTIVO: { etiqueta: 'Inactivo', tono: 'neutro' },
  DESCONTINUADO: { etiqueta: 'Descontinuado', tono: 'alerta' },
};

const cantidad = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 6 });
const porcentaje = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 2 });

/** "100" → "100" · "0.5" → "0,5" · "1250.75" → "1.250,75" */
export const formatoCantidad = (v: string | number): string => cantidad.format(Number(v));

/** "19" → "19 %" · "2.5" → "2,5 %" */
export const formatoPorcentaje = (v: string | number): string => `${porcentaje.format(Number(v))} %`;

/**
 * Decimal escrito por el usuario (coma o punto como separador) → texto para la API.
 * "0,25" → "0.25" · "100" → "100" · "1.5" → "1.5"
 */
export const normalizarDecimal = (texto: string): string => texto.trim().replace(/\s/g, '').replace(',', '.');

/** "0.25" → "0,25" para editar en es-CO. */
export const decimalParaEditar = (v: string): string => (Number(v) === 0 ? '' : v.replace('.', ','));

/** Ruta de la ficha de un producto. */
export const rutaProducto = (id: string): string => `/inventario/productos/${id}`;