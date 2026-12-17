import type { BadgeTono } from '@nohemi/ui';
import type { EstadoOrdenCompra, EstadoRecepcion, TipoDiscrepancia } from '@nohemi/contracts';

/** Estado de la orden de compra con su color. */
export const ESTADOS_OC: Readonly<Record<EstadoOrdenCompra, { etiqueta: string; tono: BadgeTono }>> = {
  BORRADOR: { etiqueta: 'Borrador', tono: 'neutro' },
  APROBADA: { etiqueta: 'Aprobada', tono: 'primario' },
  RECIBIDA_PARCIAL: { etiqueta: 'Recibida parcial', tono: 'alerta' },
  RECIBIDA: { etiqueta: 'Recibida', tono: 'exito' },
  CERRADA: { etiqueta: 'Cerrada', tono: 'neutro' },
  ANULADA: { etiqueta: 'Anulada', tono: 'peligro' },
};

const PESOS_DV = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71];

/**
 * Dígito de verificación del NIT (módulo 11 de la DIAN). Solo orienta al usuario mientras
 * escribe: el servidor lo vuelve a validar. null si el número no es un NIT válido.
 */
export function digitoVerificacion(nit: string): string | null {
  const d = nit.replace(/\D/g, '');
  if (d.length < 6 || d.length > PESOS_DV.length) return null;
  let suma = 0;
  for (let i = 0; i < d.length; i++) suma += Number(d[d.length - 1 - i]) * (PESOS_DV[i] ?? 0);
  const r = suma % 11;
  return String(r > 1 ? 11 - r : r);
}

const redondear2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Vista previa del valor de una línea (subtotal e IVA redondeados por línea). El total oficial
 * lo calcula el servidor en decimal exacto al guardar.
 */
export function valorarLineaOc(cantidad: string, costo: string, descuentoPct: string, tarifaPct: string | null) {
  const bruto = redondear2(Number(cantidad || 0) * Number(costo || 0));
  const subtotal = bruto - redondear2((bruto * Number(descuentoPct || 0)) / 100);
  const impuesto = tarifaPct === null ? 0 : redondear2((subtotal * Number(tarifaPct)) / 100);
  return { subtotal: redondear2(subtotal), impuesto, total: redondear2(subtotal + impuesto) };
}

/** Traspaso de sugerencias de compra al formulario de OC (misma pestaña). */
export const CLAVE_OC_DESDE_SUGERENCIAS = 'nohemi:oc-desde-sugerencias';

export interface OcDesdeSugerencias {
  readonly bodegaId: string;
  readonly items: readonly { readonly productoId: string; readonly cantidadBase: string; readonly empaque: string | null }[];
}

export function guardarOcDesdeSugerencias(d: OcDesdeSugerencias): void {
  try {
    sessionStorage.setItem(CLAVE_OC_DESDE_SUGERENCIAS, JSON.stringify(d));
  } catch {
    // Sin almacenamiento de sesión: el formulario abrirá vacío
  }
}

export function tomarOcDesdeSugerencias(): OcDesdeSugerencias | null {
  try {
    const crudo = sessionStorage.getItem(CLAVE_OC_DESDE_SUGERENCIAS);
    sessionStorage.removeItem(CLAVE_OC_DESDE_SUGERENCIAS);
    return crudo ? (JSON.parse(crudo) as OcDesdeSugerencias) : null;
  } catch {
    return null;
  }
}

/** "2026-12-20" → "20/12/2026" sin desfase de zona. */
export const fechaOc = (iso: string | null): string => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '—');

/**
 * Número escrito por el usuario o recibido del servidor → texto decimal con punto.
 *   "250.000" → "250000" (miles es-CO) · "1.250,5" → "1250.5" · "185000.333333" → igual (formato máquina)
 */
export function normalizarNumero(texto: string): string {
  const t = texto.trim().replace(/[\s$]/g, '');
  if (t.includes(',')) return t.replace(/\./g, '').replace(',', '.');
  if (/^\d{1,3}(\.\d{3})+$/.test(t)) return t.replace(/\./g, '');
  return t;
}

/** Estado de la recepción con su color. */
export const ESTADOS_RECEPCION: Readonly<Record<EstadoRecepcion, { etiqueta: string; tono: BadgeTono }>> = {
  EN_CONTEO: { etiqueta: 'En conteo', tono: 'neutro' },
  PENDIENTE_APROBACION: { etiqueta: 'Por aprobar', tono: 'alerta' },
  APROBADA: { etiqueta: 'Aprobada', tono: 'exito' },
  RECHAZADA: { etiqueta: 'Rechazada', tono: 'peligro' },
};

export const DISCREPANCIAS: Readonly<Record<TipoDiscrepancia, { etiqueta: string; tono: BadgeTono; ayuda: string }>> = {
  FALTANTE: { etiqueta: 'Faltante', tono: 'peligro', ayuda: 'Llegó menos de lo pendiente: la OC lo sigue esperando salvo que cierre el saldo.' },
  SOBRANTE: { etiqueta: 'Sobrante', tono: 'alerta', ayuda: 'Llegó más de lo pendiente o un producto no pedido: decida si se acepta o se devuelve.' },
  AVERIA: { etiqueta: 'Avería', tono: 'peligro', ayuda: 'Unidades en mal estado: no entran al inventario ni se pagan.' },
};

/** Borrador del conteo en este navegador: si se cierra la pestaña, no se pierde lo contado. */
export const claveBorradorRecepcion = (ordenCompraId: string) => `nohemi:recepcion:${ordenCompraId}`;
export function leerBorrador<T>(clave: string): T | null {
  try {
    const v = localStorage.getItem(clave);
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
}
export function guardarBorrador(clave: string, valor: unknown): void {
  try {
    localStorage.setItem(clave, JSON.stringify(valor));
  } catch {
    // Sin almacenamiento: el conteo vive solo en memoria
  }
}
export function borrarBorrador(clave: string): void {
  try {
    localStorage.removeItem(clave);
  } catch {
    // Nada que borrar
  }
}