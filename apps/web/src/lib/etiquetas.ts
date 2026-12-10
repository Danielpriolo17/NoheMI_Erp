/** RF-05 · Formatos de etiqueta y lote de impresión (se pasa de la pantalla de diseño a la de impresión). */

export type FormatoEtiqueta = 'ROLLO_50X25' | 'CARTA_3X10' | 'GONDOLA_A4';

export interface DefinicionFormato {
  readonly nombre: string;
  readonly descripcion: string;
  /** Página en mm. */
  readonly pagina: { readonly ancho: number; readonly alto: number };
  readonly columnas: number;
  readonly filas: number;
  readonly etiqueta: { readonly ancho: number; readonly alto: number };
  readonly margen: { readonly superior: number; readonly izquierdo: number };
  readonly separacion: { readonly horizontal: number; readonly vertical: number };
  /** Tamaños en pt y mm del contenido. */
  readonly estilo: { readonly nombrePt: number; readonly detallePt: number; readonly barrasMm: number; readonly textoBarrasPt: number; readonly relleno: number };
}

export const FORMATOS: Readonly<Record<FormatoEtiqueta, DefinicionFormato>> = {
  ROLLO_50X25: {
    nombre: 'Adhesivo 50 × 25 mm',
    descripcion: 'Rollo para impresora térmica: una etiqueta por página.',
    pagina: { ancho: 50, alto: 25 },
    columnas: 1,
    filas: 1,
    etiqueta: { ancho: 50, alto: 25 },
    margen: { superior: 0, izquierdo: 0 },
    separacion: { horizontal: 0, vertical: 0 },
    estilo: { nombrePt: 6.5, detallePt: 5.5, barrasMm: 9, textoBarrasPt: 6.5, relleno: 1.5 },
  },
  CARTA_3X10: {
    nombre: 'Hoja carta 3 × 10',
    descripcion: 'Etiquetas de 66,7 × 25,4 mm (tipo 5160) en impresora láser o de tinta.',
    pagina: { ancho: 215.9, alto: 279.4 },
    columnas: 3,
    filas: 10,
    etiqueta: { ancho: 66.7, alto: 25.4 },
    margen: { superior: 12.7, izquierdo: 4.8 },
    separacion: { horizontal: 3.2, vertical: 0 },
    estilo: { nombrePt: 7, detallePt: 6, barrasMm: 9.5, textoBarrasPt: 7, relleno: 1.8 },
  },
  GONDOLA_A4: {
    nombre: 'Góndola 90 × 40 mm',
    descripcion: 'Rótulos de estantería en hoja A4 (2 × 6) para recortar.',
    pagina: { ancho: 210, alto: 297 },
    columnas: 2,
    filas: 6,
    etiqueta: { ancho: 90, alto: 40 },
    margen: { superior: 16.5, izquierdo: 12 },
    separacion: { horizontal: 6, vertical: 4 },
    estilo: { nombrePt: 10, detallePt: 7.5, barrasMm: 13, textoBarrasPt: 8, relleno: 3 },
  },
};

export interface ItemEtiqueta {
  readonly productoId: string;
  readonly sku: string;
  readonly nombre: string;
  /** "M" · "ROLLO × 100 M" */
  readonly presentacion: string;
  readonly codigo: string;
  readonly copias: number;
}

export interface LoteEtiquetas {
  readonly formato: FormatoEtiqueta;
  /** Etiquetas ya usadas al inicio de la primera hoja (hojas parcialmente usadas). */
  readonly saltar: number;
  readonly items: readonly ItemEtiqueta[];
}

export const MAX_ETIQUETAS = 1000;
const PREFIJO = 'nohemi:etiquetas:';

/** Guarda el lote para la pestaña de impresión y devuelve su clave. Limpia lotes viejos. */
export function guardarLote(lote: LoteEtiquetas): string | null {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k?.startsWith(PREFIJO)) localStorage.removeItem(k);
    }
    const clave = crypto.randomUUID();
    localStorage.setItem(PREFIJO + clave, JSON.stringify(lote));
    return clave;
  } catch {
    return null;
  }
}

export function leerLote(clave: string): LoteEtiquetas | null {
  try {
    const crudo = localStorage.getItem(PREFIJO + clave);
    return crudo ? (JSON.parse(crudo) as LoteEtiquetas) : null;
  } catch {
    return null;
  }
}

/** Posiciones a imprimir: huecos iniciales (null) y cada copia de cada ítem, en orden. */
export function posiciones(lote: LoteEtiquetas): (ItemEtiqueta | null)[] {
  const porPagina = FORMATOS[lote.formato].columnas * FORMATOS[lote.formato].filas;
  const huecos = porPagina > 1 ? Math.min(Math.max(0, lote.saltar), porPagina - 1) : 0;
  const etiquetas = lote.items.flatMap((i) => Array<ItemEtiqueta>(Math.max(0, Math.min(i.copias, MAX_ETIQUETAS))).fill(i)).slice(0, MAX_ETIQUETAS);
  return [...Array<null>(huecos).fill(null), ...etiquetas];
}

/** Agrupa las posiciones por página. */
export function paginas(lote: LoteEtiquetas): (ItemEtiqueta | null)[][] {
  const porPagina = FORMATOS[lote.formato].columnas * FORMATOS[lote.formato].filas;
  const todas = posiciones(lote);
  const r: (ItemEtiqueta | null)[][] = [];
  for (let i = 0; i < todas.length; i += porPagina) r.push(todas.slice(i, i + porPagina));
  return r;
}