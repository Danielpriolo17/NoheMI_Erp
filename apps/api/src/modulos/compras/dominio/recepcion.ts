import {
  CERO, CIEN, type Decimal, type DomainError, type Result, cantidad, costearRecepcion, costoUnitario, dec, dinero, domainError, erosionaMargen, err, ok,
} from '@nohemi/domain-core';

/** Lo que la OC aún espera de cada producto (unidad base). */
export interface LineaEsperada {
  readonly lineaOcId: string;
  readonly productoId: string;
  readonly pendienteBase: string;
}

/** Lo que el bodeguero contó, sin conocer lo pedido (unidad base). */
export interface LineaContada {
  readonly productoId: string;
  readonly contadaBase: string;
  readonly averiadaBase: string;
}

export type TipoDiscrepancia = 'FALTANTE' | 'SOBRANTE' | 'AVERIA';

export interface Discrepancia {
  readonly tipo: TipoDiscrepancia;
  readonly productoId: string;
  readonly lineaOcId: string | null;
  readonly cantidadBase: string;
}

export interface ResultadoComparacion {
  /** Por producto contado: la línea de la OC a la que corresponde (null = no pedido) y lo aceptable (contado − averiado). */
  readonly lineas: readonly { readonly productoId: string; readonly lineaOcId: string | null; readonly aceptadaBase: string }[];
  readonly discrepancias: readonly Discrepancia[];
}

/**
 * CB-07 barrera 1 · Compara el conteo ciego contra lo pendiente de la OC:
 *  - faltante: la OC esperaba más de lo que llegó (también si un ítem no se contó);
 *  - sobrante: llegó más de lo pendiente, o un producto que la OC no pide;
 *  - avería: unidades contadas en mal estado (no entran al inventario).
 */
export function compararConteo(esperadas: readonly LineaEsperada[], contadas: readonly LineaContada[]): ResultadoComparacion {
  const porProducto = new Map(contadas.map((c) => [c.productoId, c]));
  const lineas: { productoId: string; lineaOcId: string | null; aceptadaBase: string }[] = [];
  const discrepancias: Discrepancia[] = [];

  for (const e of esperadas) {
    const c = porProducto.get(e.productoId);
    const contada = dec(c?.contadaBase ?? 0);
    const averiada = dec(c?.averiadaBase ?? 0);
    const pendiente = dec(e.pendienteBase);
    if (c) lineas.push({ productoId: e.productoId, lineaOcId: e.lineaOcId, aceptadaBase: cantidad(contada.minus(averiada)).toString() });
    if (contada.lt(pendiente)) discrepancias.push({ tipo: 'FALTANTE', productoId: e.productoId, lineaOcId: e.lineaOcId, cantidadBase: cantidad(pendiente.minus(contada)).toString() });
    if (contada.gt(pendiente)) discrepancias.push({ tipo: 'SOBRANTE', productoId: e.productoId, lineaOcId: e.lineaOcId, cantidadBase: cantidad(contada.minus(pendiente)).toString() });
    if (averiada.gt(0)) discrepancias.push({ tipo: 'AVERIA', productoId: e.productoId, lineaOcId: e.lineaOcId, cantidadBase: cantidad(averiada).toString() });
  }
  const pedidos = new Set(esperadas.map((e) => e.productoId));
  for (const c of contadas) {
    if (pedidos.has(c.productoId)) continue;
    const contada = dec(c.contadaBase);
    const averiada = dec(c.averiadaBase);
    lineas.push({ productoId: c.productoId, lineaOcId: null, aceptadaBase: cantidad(contada.minus(averiada)).toString() });
    discrepancias.push({ tipo: 'SOBRANTE', productoId: c.productoId, lineaOcId: null, cantidadBase: cantidad(contada).toString() });
    if (averiada.gt(0)) discrepancias.push({ tipo: 'AVERIA', productoId: c.productoId, lineaOcId: null, cantidadBase: cantidad(averiada).toString() });
  }
  return { lineas, discrepancias };
}

export interface ProductoContable {
  readonly sku: string;
  readonly decimales: number;
  readonly controlaSerie: boolean;
  readonly esKit: boolean;
  readonly activo: boolean;
}

/** Valida el conteo antes de comparar: decimales de la unidad, averías y series de las unidades buenas. */
export function validarConteo(
  contadas: readonly (LineaContada & { readonly series: readonly string[] })[],
  productos: ReadonlyMap<string, ProductoContable>,
): Result<void, DomainError> {
  if (!contadas.some((c) => dec(c.contadaBase).gt(0))) return err(domainError('VALIDACION', 'No se contó ninguna unidad'));
  for (const [i, c] of contadas.entries()) {
    const linea = { linea: i + 1 };
    const p = productos.get(c.productoId);
    if (!p) return err(domainError('NO_ENCONTRADO', `El producto de la línea ${i + 1} no existe`, linea));
    if (p.esKit) return err(domainError('VALIDACION', `${p.sku} es un kit: se reciben sus componentes`, linea));
    const contada = dec(c.contadaBase);
    const averiada = dec(c.averiadaBase);
    for (const v of [contada, averiada]) {
      if (v.decimalPlaces() > Math.min(p.decimales, 4)) {
        return err(domainError('DECIMALES_NO_PERMITIDOS', p.decimales === 0 ? `${p.sku}: cuente unidades enteras` : `${p.sku}: hasta ${p.decimales} decimales`, linea));
      }
    }
    if (averiada.gt(contada)) return err(domainError('VALIDACION', `${p.sku}: las averiadas no pueden superar las contadas`, linea));
    if (p.controlaSerie) {
      const buenas = contada.minus(averiada);
      if (c.series.length !== buenas.toNumber()) {
        return err(domainError('VALIDACION', `${p.sku} controla serie: registre ${buenas.toString()} número(s) de serie, uno por unidad en buen estado (lleva ${c.series.length})`, linea));
      }
      if (new Set(c.series).size !== c.series.length) return err(domainError('DUPLICADO', `${p.sku}: hay números de serie repetidos`, linea));
    } else if (c.series.length > 0) {
      return err(domainError('VALIDACION', `${p.sku} no controla números de serie`, linea));
    }
  }
  return ok(undefined);
}

/** Costo neto por unidad base de una línea de OC: (costo del empaque − descuento) / factor. */
export function costoBaseOc(costoUnitarioEmpaque: string, descuentoPct: string, factor: string): Decimal {
  return costoUnitario(dec(costoUnitarioEmpaque).times(CIEN.minus(dec(descuentoPct)).div(CIEN)).div(dec(factor)));
}

export interface LineaValorable {
  readonly clave: string;
  readonly aceptadaBase: string;
  /** Costo neto por unidad base, sin gastos. */
  readonly costoBase: string;
  readonly tarifaPct: string | null;
}

export interface ValoracionRecepcion {
  /** clave → costo por unidad base con flete y seguro prorrateados (entra al Kardex). */
  readonly costoEntrada: ReadonlyMap<string, Decimal>;
  readonly mercancia: Decimal;
  readonly gastos: Decimal;
  readonly impuestos: Decimal;
  /** Lo que se causa en Cuentas por Pagar: mercancía aceptada + gastos + IVA de la mercancía. */
  readonly subtotal: Decimal;
  readonly total: Decimal;
}

/**
 * RF-08 · Valoriza lo aceptado: valor de cada línea al costo neto de la OC, flete y seguro
 * prorrateados por valor (suma exacta) y el IVA de la mercancía, línea por línea.
 */
export function valorarRecepcion(lineas: readonly LineaValorable[], flete: string, seguro: string): Result<ValoracionRecepcion, DomainError> {
  const conCantidad = lineas.filter((l) => dec(l.aceptadaBase).gt(0));
  const gastos = dinero(dec(flete).plus(dec(seguro)));
  if (conCantidad.length === 0) {
    if (gastos.gt(0)) return err(domainError('VALIDACION', 'No hay mercancía aceptada a la cual cargar el flete o el seguro'));
    return ok({ costoEntrada: new Map(), mercancia: CERO, gastos: CERO, impuestos: CERO, subtotal: CERO, total: CERO });
  }
  const valores = conCantidad.map((l) => ({ ...l, valor: dinero(dec(l.aceptadaBase).times(dec(l.costoBase))) }));
  if (gastos.gt(0) && valores.every((v) => v.valor.isZero())) return err(domainError('VALIDACION', 'La mercancía aceptada no tiene costo: no se puede prorratear el flete'));
  const costos = costearRecepcion(
    valores.map((v) => ({ clave: v.clave, cantidadBase: v.aceptadaBase, valorLinea: v.valor })),
    flete,
    seguro,
  );
  if (!costos.ok) return costos;
  let mercancia = CERO;
  let impuestos = CERO;
  for (const v of valores) {
    mercancia = mercancia.plus(v.valor);
    if (v.tarifaPct !== null) impuestos = impuestos.plus(dinero(v.valor.times(dec(v.tarifaPct)).div(CIEN)));
  }
  const subtotal = mercancia.plus(gastos);
  return ok({ costoEntrada: costos.value, mercancia, gastos, impuestos, subtotal, total: subtotal.plus(impuestos) });
}

/** Estado de la OC después de sumar lo recibido. */
export function estadoOcTrasRecepcion(lineas: readonly { cantidadBase: string; recibidaBase: string }[], cerrarSaldo: boolean): 'RECIBIDA' | 'RECIBIDA_PARCIAL' | 'CERRADA' {
  if (lineas.every((l) => dec(l.recibidaBase).gte(dec(l.cantidadBase)))) return 'RECIBIDA';
  return cerrarSaldo ? 'CERRADA' : 'RECIBIDA_PARCIAL';
}

const sumarDias = (fecha: string, dias: number) => {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
};

/** Vencimiento y pronto pago de la cuenta por pagar según las condiciones del proveedor. */
export function condicionesPago(fechaFactura: string, p: { plazoDias: number; prontoPagoPct: string; prontoPagoDias: number }) {
  return {
    vencimiento: sumarDias(fechaFactura, p.plazoDias),
    prontoPagoPct: p.prontoPagoPct,
    prontoPagoHasta: dec(p.prontoPagoPct).gt(0) && p.prontoPagoDias > 0 ? sumarDias(fechaFactura, p.prontoPagoDias) : null,
  };
}

/**
 * RF-08 · Precio mínimo con el nuevo CPP (costo × (1 + margen mínimo de la categoría)) y alerta
 * si el precio de venta vigente ya no lo cubre.
 */
export function revisarMargen(nuevoCpp: string, margenMinimoPct: string, precioVigenteBase: string | null): { precioMinimo: string; erosiona: boolean } {
  const precioMinimo = costoUnitario(dec(nuevoCpp).times(CIEN.plus(dec(margenMinimoPct)).div(CIEN)));
  return { precioMinimo: precioMinimo.toString(), erosiona: precioVigenteBase !== null && erosionaMargen(precioVigenteBase, nuevoCpp, margenMinimoPct) };
}