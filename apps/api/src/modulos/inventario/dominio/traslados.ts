import { type DomainError, type Result, cantidad, dec, dinero, domainError, err, ok } from '@nohemi/domain-core';

/** RF-10 · Horas para confirmar un traslado si el parámetro del sistema no existe. */
export const HORAS_CONFIRMACION_PREDETERMINADAS = 48;

export interface ProductoTrasladable {
  readonly sku: string;
  readonly decimales: number;
  readonly controlaSerie: boolean;
  readonly esKit: boolean;
  readonly activo: boolean;
}

export interface LineaDespacho {
  readonly productoId: string;
  readonly cantidadBase: string;
  readonly series: readonly string[];
}

/**
 * Valida lo que sale de la bodega origen: productos activos y no kits, decimales de la unidad,
 * existencia disponible y una serie en stock en el origen por cada unidad de los productos con serie.
 */
export function validarDespacho(
  lineas: readonly LineaDespacho[],
  productos: ReadonlyMap<string, ProductoTrasladable>,
  disponibles: ReadonlyMap<string, string>,
  seriesEnOrigen: ReadonlySet<string>,
): Result<void, DomainError> {
  for (const [i, l] of lineas.entries()) {
    const linea = { linea: i + 1 };
    const p = productos.get(l.productoId);
    if (!p) return err(domainError('NO_ENCONTRADO', `El producto de la línea ${i + 1} no existe`, linea));
    if (p.esKit) return err(domainError('VALIDACION', `${p.sku} es un kit: se trasladan sus componentes`, linea));
    if (!p.activo) return err(domainError('SKU_BLOQUEADO', `${p.sku} no está activo`, linea));
    const q = dec(l.cantidadBase);
    if (q.decimalPlaces() > Math.min(p.decimales, 4)) {
      return err(domainError('DECIMALES_NO_PERMITIDOS', p.decimales === 0 ? `${p.sku}: solo unidades enteras` : `${p.sku}: hasta ${p.decimales} decimales`, linea));
    }
    const disponible = dec(disponibles.get(l.productoId) ?? 0);
    if (q.gt(disponible)) {
      return err(domainError('STOCK_INSUFICIENTE', `${p.sku}: hay ${disponible.toString()} disponibles en el origen y se quieren enviar ${q.toString()}`, linea));
    }
    if (p.controlaSerie) {
      if (l.series.length !== q.toNumber()) return err(domainError('VALIDACION', `${p.sku} controla serie: registre ${q.toString()} número(s) de serie (lleva ${l.series.length})`, linea));
      if (new Set(l.series).size !== l.series.length) return err(domainError('DUPLICADO', `${p.sku}: hay números de serie repetidos`, linea));
      const ajena = l.series.find((n) => !seriesEnOrigen.has(`${l.productoId}|${n}`));
      if (ajena) return err(domainError('VALIDACION', `La serie ${ajena} de ${p.sku} no está en stock en la bodega origen`, linea));
    } else if (l.series.length > 0) {
      return err(domainError('VALIDACION', `${p.sku} no controla números de serie`, linea));
    }
  }
  return ok(undefined);
}

export interface LineaEnviada {
  readonly productoId: string;
  readonly sku: string;
  readonly decimales: number;
  readonly controlaSerie: boolean;
  readonly enviadaBase: string;
  readonly costoUnitario: string;
  readonly series: readonly string[];
}

export interface LineaRecibida {
  readonly productoId: string;
  readonly recibidaBase: string;
  readonly series: readonly string[];
}

export interface ResultadoRecepcionTraslado {
  readonly lineas: readonly {
    readonly productoId: string;
    readonly recibidaBase: string;
    readonly faltanteBase: string;
    readonly seriesRecibidas: readonly string[];
    readonly seriesFaltantes: readonly string[];
  }[];
  /** Lo que se retiene en la cuenta de investigación del responsable del transporte. */
  readonly faltantes: readonly { readonly productoId: string; readonly cantidadBase: string; readonly valor: string }[];
}

/**
 * RF-10 · Confronta el conteo del destino con lo despachado. Lo no contado es faltante y queda en
 * investigación; contar más de lo enviado no se acepta (se resuelve con un ajuste en el destino).
 */
export function compararRecepcionTraslado(enviadas: readonly LineaEnviada[], recibidas: readonly LineaRecibida[]): Result<ResultadoRecepcionTraslado, DomainError> {
  const porProducto = new Map(recibidas.map((r) => [r.productoId, r]));
  const enviados = new Set(enviadas.map((e) => e.productoId));
  const intruso = recibidas.find((r) => !enviados.has(r.productoId));
  if (intruso) return err(domainError('VALIDACION', 'Se contó un producto que no viene en este traslado'));
  const lineas: ResultadoRecepcionTraslado['lineas'][number][] = [];
  const faltantes: ResultadoRecepcionTraslado['faltantes'][number][] = [];
  for (const [i, e] of enviadas.entries()) {
    const linea = { linea: i + 1 };
    const r = porProducto.get(e.productoId);
    const recibida = dec(r?.recibidaBase ?? 0);
    const enviada = dec(e.enviadaBase);
    if (recibida.isNegative()) return err(domainError('VALIDACION', `${e.sku}: la cantidad no puede ser negativa`, linea));
    if (recibida.decimalPlaces() > Math.min(e.decimales, 4)) {
      return err(domainError('DECIMALES_NO_PERMITIDOS', e.decimales === 0 ? `${e.sku}: cuente unidades enteras` : `${e.sku}: hasta ${e.decimales} decimales`, linea));
    }
    if (recibida.gt(enviada)) {
      return err(domainError('VALIDACION', `${e.sku}: se contó más de lo que salió del origen. Revise el conteo; un sobrante real se registra con un ajuste en el destino`, linea));
    }
    let seriesRecibidas: readonly string[] = [];
    let seriesFaltantes: readonly string[] = [];
    if (e.controlaSerie) {
      const enviadasSet = new Set(e.series);
      const leidas = r?.series ?? [];
      if (new Set(leidas).size !== leidas.length) return err(domainError('DUPLICADO', `${e.sku}: hay números de serie repetidos`, linea));
      const ajena = leidas.find((n) => !enviadasSet.has(n));
      if (ajena) return err(domainError('VALIDACION', `La serie ${ajena} de ${e.sku} no viene en este traslado`, linea));
      if (leidas.length !== recibida.toNumber()) return err(domainError('VALIDACION', `${e.sku} controla serie: escanee ${recibida.toString()} número(s) de serie (lleva ${leidas.length})`, linea));
      seriesRecibidas = leidas;
      seriesFaltantes = e.series.filter((n) => !leidas.includes(n));
    }
    const faltante = cantidad(enviada.minus(recibida));
    lineas.push({ productoId: e.productoId, recibidaBase: recibida.toString(), faltanteBase: faltante.toString(), seriesRecibidas, seriesFaltantes });
    if (faltante.gt(0)) faltantes.push({ productoId: e.productoId, cantidadBase: faltante.toString(), valor: dinero(faltante.times(dec(e.costoUnitario))).toString() });
  }
  return ok({ lineas, faltantes });
}

/** Momento límite para confirmar la recepción. */
export function limiteConfirmacion(despacho: Date, horas: number): Date {
  return new Date(despacho.getTime() + horas * 3_600_000);
}

/** Horas parametrizadas, saneadas (1 a 720). */
export function horasConfirmacion(valor: unknown): number {
  const n = typeof valor === 'number' ? valor : typeof valor === 'string' ? Number(valor) : Number.NaN;
  return Number.isInteger(n) && n >= 1 && n <= 720 ? n : HORAS_CONFIRMACION_PREDETERMINADAS;
}

/**
 * SoD del traslado: quien despacha o quien transporta no puede confirmar la recepción (así nadie
 * certifica su propio faltante).
 */
export function validarReceptor(usuarioId: string, t: { despachadoPorId: string; responsableTransporteId: string }): Result<void, DomainError> {
  if (usuarioId === t.despachadoPorId) return err(domainError('SOD', 'Quien despachó el traslado no puede confirmar su recepción'));
  if (usuarioId === t.responsableTransporteId) return err(domainError('SOD', 'El responsable del transporte no puede confirmar la recepción de lo que transportó'));
  return ok(undefined);
}