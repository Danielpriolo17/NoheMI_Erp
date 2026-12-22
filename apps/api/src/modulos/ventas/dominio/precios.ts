/**
 * RF-12 · Motor de precios: tarifa de la lista del cliente (o la predeterminada), descuento
 * por volumen según la escala más específica y descuento manual, sin bajar nunca del piso de
 * margen mínimo de la categoría sobre el costo promedio vigente.
 */
import { type DomainError, type Result, CIEN, Decimal, costoUnitario, dec, dinero, domainError, err, ok } from '@nohemi/domain-core';

export interface Escala {
  readonly productoId: string | null;
  readonly categoriaId: string | null;
  readonly cantidadMinimaBase: string;
  readonly descuentoPct: string;
}

/**
 * Descuento por volumen. Decide el alcance más específico que tenga escalas (producto, luego la
 * categoría más cercana hacia arriba, luego toda la lista) y dentro de él el tramo más alto
 * alcanzado. Una escala propia del producto reemplaza a la de su categoría, aunque no se alcance.
 */
export function descuentoPorVolumen(escalas: readonly Escala[], productoId: string, categorias: readonly string[], cantidadBase: string): string {
  const alcances: ((e: Escala) => boolean)[] = [
    (e) => e.productoId === productoId,
    ...categorias.map((c) => (e: Escala) => e.categoriaId === c),
    (e) => e.productoId === null && e.categoriaId === null,
  ];
  const q = dec(cantidadBase);
  for (const enAlcance of alcances) {
    const propias = escalas.filter(enAlcance);
    if (propias.length === 0) continue;
    const alcanzadas = propias.filter((e) => dec(e.cantidadMinimaBase).lte(q));
    if (alcanzadas.length === 0) return '0';
    return alcanzadas.reduce((m, e) => (dec(e.cantidadMinimaBase).gt(dec(m.cantidadMinimaBase)) ? e : m)).descuentoPct;
  }
  return '0';
}

/** Precio mínimo sin IVA de una presentación: costo × factor × (1 + margen mínimo). Sin costo, no hay piso. */
export function precioMinimo(cpp: string, factor: string, margenMinimoPct: string): string | null {
  if (!dec(cpp).gt(0)) return null;
  return costoUnitario(dec(cpp).times(dec(factor)).times(CIEN.plus(dec(margenMinimoPct))).div(CIEN)).toString();
}

/** Margen sobre el costo: (precio − costo) / costo × 100. */
export function margenSobreCosto(precio: string, cpp: string, factor: string): string | null {
  const costo = dec(cpp).times(dec(factor));
  if (!costo.gt(0)) return null;
  return dec(precio).minus(costo).div(costo).times(CIEN).toDecimalPlaces(2).toFixed(2);
}

const piso2 = (d: Decimal) => d.toDecimalPlaces(2, Decimal.ROUND_DOWN);

export interface EntradaLiquidacion {
  readonly sku: string;
  /** Sin IVA por unidad de venta; null = sin precio en la lista ni en la predeterminada. */
  readonly precioLista: string | null;
  readonly factor: string;
  readonly cantidad: string;
  readonly ivaPct: string;
  readonly cpp: string;
  readonly margenMinimoPct: string;
  readonly descuentoVolumenPct: string;
  readonly descuentoManualPct: string;
  readonly descuentoLibrePct: string;
}

export interface PrecioLiquidado {
  readonly precioLista: string;
  readonly descuentoVolumenPct: string;
  readonly descuentoManualPct: string;
  readonly precioUnitario: string;
  readonly precioUnitarioConIva: string;
  readonly subtotal: string;
  readonly iva: string;
  readonly total: string;
  readonly estadoMargen: 'OK' | 'LIMITADO' | 'SIN_COSTO';
  readonly descuentoMaximoPct: string | null;
  readonly precioMinimo: string | null;
  readonly requiereAutorizacion: boolean;
}

/**
 * Liquida una línea. El descuento por volumen se recorta solo para respetar el piso (LIMITADO);
 * un precio de lista o un descuento manual que lo rompen bloquean la línea (MARGEN_MINIMO).
 */
export function liquidar(e: EntradaLiquidacion): Result<PrecioLiquidado, DomainError> {
  if (e.precioLista === null) return err(domainError('SIN_PRECIO', `${e.sku} no tiene precio en la lista ni en la de mostrador`));
  const lista = dec(e.precioLista);
  const minimo = precioMinimo(e.cpp, e.factor, e.margenMinimoPct);
  const piso = minimo === null ? null : dec(minimo);
  if (piso && lista.lt(piso)) {
    return err(domainError('MARGEN_MINIMO', `El precio de lista de ${e.sku} quedó por debajo del margen mínimo: actualice la lista de precios`));
  }

  let volumen = dec(e.descuentoVolumenPct);
  let limitado = false;
  if (piso && lista.times(CIEN.minus(volumen)).div(CIEN).lt(piso)) {
    volumen = piso2(CIEN.minus(piso.times(CIEN).div(lista)));
    limitado = true;
  }
  const trasVolumen = lista.times(CIEN.minus(volumen)).div(CIEN);
  const maximo = piso ? Decimal.max(0, piso2(CIEN.minus(piso.times(CIEN).div(trasVolumen)))) : null;
  const manual = dec(e.descuentoManualPct);
  const neto = trasVolumen.times(CIEN.minus(manual)).div(CIEN);
  if (piso && neto.lt(piso)) {
    return err(
      domainError('MARGEN_MINIMO', `El descuento de ${e.sku} baja el precio del mínimo permitido: máximo ${maximo?.toFixed(2) ?? '0.00'} %`, {
        descuentoMaximoPct: maximo?.toFixed(2) ?? '0.00',
      }),
    );
  }

  const precioUnitario = costoUnitario(neto);
  const subtotal = dinero(precioUnitario.times(dec(e.cantidad)));
  const iva = dinero(subtotal.times(dec(e.ivaPct)).div(CIEN));
  return ok({
    precioLista: lista.toString(),
    descuentoVolumenPct: volumen.toFixed(2),
    descuentoManualPct: manual.toFixed(2),
    precioUnitario: precioUnitario.toString(),
    precioUnitarioConIva: dinero(precioUnitario.times(CIEN.plus(dec(e.ivaPct))).div(CIEN)).toFixed(2),
    subtotal: subtotal.toFixed(2),
    iva: iva.toFixed(2),
    total: subtotal.plus(iva).toFixed(2),
    estadoMargen: piso === null ? 'SIN_COSTO' : limitado ? 'LIMITADO' : 'OK',
    descuentoMaximoPct: maximo === null ? null : maximo.toFixed(2),
    precioMinimo: minimo,
    requiereAutorizacion: manual.gt(dec(e.descuentoLibrePct)),
  });
}

/** Lee `ventas.descuento_libre_pct`: un número entre 0 y 100; si no, 5. */
export function descuentoLibre(valor: unknown): string {
  const n = typeof valor === 'number' ? valor : typeof valor === 'string' ? Number(valor) : Number.NaN;
  return Number.isFinite(n) && n >= 0 && n <= 100 ? dec(n).toFixed(2) : '5.00';
}

/**
 * Redondea el precio con IVA al múltiplo indicado (lo que ve el cliente en la tirilla) y
 * devuelve el precio sin IVA que lo produce. Redondeo 0 = sin redondear.
 */
export function redondearConIva(precioSinIva: Decimal, ivaPct: string, redondeo: string): string | null {
  const factorIva = CIEN.plus(dec(ivaPct)).div(CIEN);
  let conIva = precioSinIva.times(factorIva);
  const r = dec(redondeo);
  if (r.gt(0)) conIva = conIva.div(r).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).times(r);
  const sinIva = costoUnitario(conIva.div(factorIva));
  return sinIva.gt(0) ? sinIva.toString() : null;
}

export interface FilaMasiva {
  readonly productoUnidadId: string;
  readonly factor: string;
  readonly ivaPct: string;
  readonly cpp: string;
  readonly margenMinimoPct: string;
  readonly precioActual: string | null;
  readonly precioOrigen: string | null;
}

export type ModoMasivo =
  | { readonly modo: 'PORCENTAJE'; readonly porcentaje: string; readonly redondeo: string }
  | { readonly modo: 'COPIA_LISTA'; readonly porcentaje: string; readonly sobrescribir: boolean; readonly redondeo: string }
  | { readonly modo: 'POR_MARGEN'; readonly margenPct: string; readonly sobrescribir: boolean; readonly redondeo: string };

/**
 * Precio nuevo de una fila en un ajuste masivo, o null si no aplica: sin precio que ajustar,
 * sin precio de origen, sin costo para calcular por margen o con precio ya fijado y sin
 * permiso de sobrescribir.
 */
export function precioMasivo(f: FilaMasiva, m: ModoMasivo): string | null {
  const factor = (pct: string) => CIEN.plus(dec(pct)).div(CIEN);
  if (m.modo === 'PORCENTAJE') {
    return f.precioActual === null ? null : redondearConIva(dec(f.precioActual).times(factor(m.porcentaje)), f.ivaPct, m.redondeo);
  }
  if (!m.sobrescribir && f.precioActual !== null) return null;
  if (m.modo === 'COPIA_LISTA') {
    return f.precioOrigen === null ? null : redondearConIva(dec(f.precioOrigen).times(factor(m.porcentaje)), f.ivaPct, m.redondeo);
  }
  if (!dec(f.cpp).gt(0)) return null;
  return redondearConIva(dec(f.cpp).times(dec(f.factor)).times(factor(m.margenPct)), f.ivaPct, m.redondeo);
}

/** Con IVA, para mostrar. */
export const conIva = (precio: string, ivaPct: string) => dinero(dec(precio).times(CIEN.plus(dec(ivaPct))).div(CIEN)).toFixed(2);