/**
 * RF-11 · Toma física por conteos cíclicos ABC.
 *
 * El corte congela el saldo de cada producto; la operación sigue y cada línea se compara
 * con el teórico del instante en que se registra (saldo congelado + movimientos posteriores).
 * Lo que excede la tolerancia de su categoría pasa a un reconteo ciego por otra persona, y las
 * diferencias solo llegan al Kardex con la aprobación y un motivo tipificado.
 */
import { type DomainError, type Result, CIEN, dec, domainError, err, ok } from '@nohemi/domain-core';

export type ClaseAbc = 'A' | 'B' | 'C';
export type MotivoDiferencia = 'MERMA' | 'ROTURA' | 'ROBO' | 'ERROR_DIGITACION';

/** Días entre conteos de cada clase: A cada mes, B cada trimestre, C cada semestre. */
export const FRECUENCIA_PREDETERMINADA: Readonly<Record<ClaseAbc, number>> = { A: 30, B: 90, C: 180 };

/** Lee el parámetro `conteos.frecuencia_dias`; un valor ausente o inválido toma el predeterminado. */
export function frecuencias(valor: unknown): Record<ClaseAbc, number> {
  const v = (typeof valor === 'object' && valor !== null ? valor : {}) as Record<string, unknown>;
  const leer = (c: ClaseAbc) => {
    const n = v[c];
    return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 730 ? n : FRECUENCIA_PREDETERMINADA[c];
  };
  return { A: leer('A'), B: leer('B'), C: leer('C') };
}

/**
 * Pareto ABC: en orden de valor, es A todo lo que empieza antes del 80 % acumulado, B lo que
 * empieza antes del 95 % y C el resto. Un producto sin valor es C.
 */
export function clasificarAbc(items: readonly { readonly productoId: string; readonly valor: string }[]): Map<string, ClaseAbc> {
  const orden = [...items].sort((a, b) => dec(b.valor).comparedTo(dec(a.valor)) || a.productoId.localeCompare(b.productoId));
  const total = orden.reduce((t, i) => (dec(i.valor).gt(0) ? t.plus(dec(i.valor)) : t), dec(0));
  const r = new Map<string, ClaseAbc>();
  let acumulado = dec(0);
  for (const i of orden) {
    const valor = dec(i.valor);
    if (!valor.gt(0) || total.isZero()) {
      r.set(i.productoId, 'C');
      continue;
    }
    const antes = acumulado.div(total);
    r.set(i.productoId, antes.lt('0.8') ? 'A' : antes.lt('0.95') ? 'B' : 'C');
    acumulado = acumulado.plus(valor);
  }
  return r;
}

export interface ProductoContable {
  readonly sku: string;
  readonly decimales: number;
  readonly controlaSerie: boolean;
}

/** Lo contado: no negativo, con los decimales de la unidad base y una serie por unidad. */
export function validarRegistro(p: ProductoContable, cantidadBase: string, series: readonly string[]): Result<void, DomainError> {
  const q = dec(cantidadBase);
  if (q.isNegative()) return err(domainError('VALIDACION', `La cantidad de ${p.sku} no puede ser negativa`));
  if (q.decimalPlaces() > p.decimales) {
    return err(domainError('DECIMALES_NO_PERMITIDOS', `${p.sku} admite ${p.decimales === 0 ? 'solo cantidades enteras' : `hasta ${p.decimales} decimales`}`));
  }
  if (!p.controlaSerie) {
    return series.length > 0 ? err(domainError('VALIDACION', `${p.sku} no controla número de serie`)) : ok(undefined);
  }
  if (!q.isInteger() || !q.equals(series.length)) {
    return err(domainError('VALIDACION', `${p.sku} controla serie: escanee un número por unidad (${q.toString()} unidades, ${series.length} series)`));
  }
  if (new Set(series).size !== series.length) return err(domainError('VALIDACION', `${p.sku} tiene números de serie repetidos`));
  return ok(undefined);
}

/** El reconteo es solo de las líneas marcadas y lo hace una persona distinta de quien contó primero. */
export function validarReconteo(usuarioId: string, linea: { readonly sku: string; readonly requiereReconteo: boolean; readonly conteo1PorId: string | null }): Result<void, DomainError> {
  if (!linea.requiereReconteo) return err(domainError('VALIDACION', `${linea.sku} no requiere reconteo`));
  if (linea.conteo1PorId === usuarioId) return err(domainError('SOD', `El reconteo de ${linea.sku} lo hace una persona distinta de quien contó primero`));
  return ok(undefined);
}

export interface SerieConocida {
  readonly numero: string;
  readonly estado: string;
  readonly bodegaId: string | null;
}

/**
 * Una serie contada que el sistema no conoce es un sobrante; una que figura en otra bodega o
 * ya vendida no se puede «encontrar» aquí: se corrige con un traslado o una devolución.
 */
export function validarSeriesContadas(sku: string, series: readonly string[], conocidas: ReadonlyMap<string, SerieConocida>, bodegaId: string): Result<void, DomainError> {
  for (const numero of series) {
    const s = conocidas.get(numero);
    if (!s) continue;
    if (s.estado === 'EN_STOCK' && s.bodegaId !== bodegaId) {
      return err(domainError('VALIDACION', `La serie ${numero} de ${sku} figura en otra bodega: regístrela con un traslado`));
    }
    if (s.estado !== 'EN_STOCK' && s.estado !== 'DADA_DE_BAJA') {
      return err(domainError('VALIDACION', `La serie ${numero} de ${sku} figura vendida o entregada: reingrésela por devolución`));
    }
  }
  return ok(undefined);
}

export function diferenciaSeries(contadas: readonly string[], teoricas: readonly string[]): { faltantes: string[]; sobrantes: string[] } {
  const c = new Set(contadas);
  const t = new Set(teoricas);
  return { faltantes: teoricas.filter((s) => !c.has(s)).sort(), sobrantes: contadas.filter((s) => !t.has(s)).sort() };
}

/**
 * Dentro de tolerancia: |contado − teórico| ≤ teórico × tolerancia %. Con teórico cero, cualquier
 * hallazgo la excede; con serie, cualquier número de diferencia también.
 */
export function dentroDeTolerancia(contado: string, teorico: string, toleranciaPct: string, series?: { faltantes: readonly string[]; sobrantes: readonly string[] }): boolean {
  const diferencia = dec(contado).minus(dec(teorico)).abs();
  if (series) return diferencia.isZero() && series.faltantes.length === 0 && series.sobrantes.length === 0;
  if (diferencia.isZero()) return true;
  return diferencia.lte(dec(teorico).times(dec(toleranciaPct)).div(CIEN));
}

export interface LineaEvaluable {
  readonly id: string;
  readonly sku: string;
  readonly controlaSerie: boolean;
  readonly tolerancia: string;
  readonly requiereReconteo: boolean;
  readonly conteo1: string | null;
  readonly teorico1: string | null;
  readonly series1: readonly string[];
  readonly seriesTeoricas1: readonly string[];
  readonly conteo2: string | null;
  readonly teorico2: string | null;
  readonly series2: readonly string[];
  readonly seriesTeoricas2: readonly string[];
}

export interface Evaluacion {
  readonly lineaId: string;
  readonly requiereReconteo: boolean;
  /** Contado − teórico del conteo final; null mientras esté en reconteo. */
  readonly diferenciaFinal: string | null;
  readonly exacta: boolean | null;
  readonly seriesFaltantes: string[];
  readonly seriesSobrantes: string[];
}

const evaluar = (l: LineaEvaluable, contado: string, teorico: string, series: readonly string[], teoricas: readonly string[]) => {
  const dif = l.controlaSerie ? diferenciaSeries(series, teoricas) : { faltantes: [], sobrantes: [] };
  return {
    exacta: dentroDeTolerancia(contado, teorico, l.tolerancia, l.controlaSerie ? dif : undefined),
    diferencia: dec(contado).minus(dec(teorico)).toString(),
    ...dif,
  };
};

/**
 * Cierra una ronda. Ronda 1: todo debe estar contado; lo que excede la tolerancia va a reconteo.
 * Ronda 2: el reconteo de cada línea marcada es el conteo final de esa línea.
 */
export function evaluarRonda(
  ronda: 1 | 2,
  lineas: readonly LineaEvaluable[],
): Result<{ estado: 'EN_RECONTEO' | 'PENDIENTE_APROBACION'; aReconteo: number; evaluaciones: Evaluacion[] }, DomainError> {
  if (lineas.length === 0) return err(domainError('VALIDACION', 'El conteo no tiene productos'));
  if (ronda === 1) {
    const pendientes = lineas.filter((l) => l.conteo1 === null || l.teorico1 === null);
    if (pendientes.length) {
      return err(domainError('VALIDACION', `${pendientes.length === 1 ? 'Falta 1 producto' : `Faltan ${pendientes.length} productos`} por contar: registre 0 si no encontró unidades`, { pendientes: pendientes.length }));
    }
    const evaluaciones = lineas.map((l): Evaluacion => {
      const e = evaluar(l, l.conteo1 as string, l.teorico1 as string, l.series1, l.seriesTeoricas1);
      return e.exacta
        ? { lineaId: l.id, requiereReconteo: false, diferenciaFinal: e.diferencia, exacta: true, seriesFaltantes: e.faltantes, seriesSobrantes: e.sobrantes }
        : { lineaId: l.id, requiereReconteo: true, diferenciaFinal: null, exacta: null, seriesFaltantes: [], seriesSobrantes: [] };
    });
    const aReconteo = evaluaciones.filter((e) => e.requiereReconteo).length;
    return ok({ estado: aReconteo ? 'EN_RECONTEO' : 'PENDIENTE_APROBACION', aReconteo, evaluaciones });
  }

  const marcadas = lineas.filter((l) => l.requiereReconteo);
  const pendientes = marcadas.filter((l) => l.conteo2 === null || l.teorico2 === null);
  if (pendientes.length) {
    return err(domainError('VALIDACION', `${pendientes.length === 1 ? 'Falta 1 producto' : `Faltan ${pendientes.length} productos`} por recontar`, { pendientes: pendientes.length }));
  }
  const evaluaciones = marcadas.map((l): Evaluacion => {
    const e = evaluar(l, l.conteo2 as string, l.teorico2 as string, l.series2, l.seriesTeoricas2);
    return { lineaId: l.id, requiereReconteo: true, diferenciaFinal: e.diferencia, exacta: e.exacta, seriesFaltantes: e.faltantes, seriesSobrantes: e.sobrantes };
  });
  return ok({ estado: 'PENDIENTE_APROBACION', aReconteo: 0, evaluaciones });
}

export interface LineaConDiferencia {
  readonly id: string;
  readonly productoId: string;
  readonly sku: string;
  readonly controlaSerie: boolean;
  readonly diferencia: string;
  readonly seriesFaltantes: readonly string[];
  readonly seriesSobrantes: readonly string[];
  /** CPP vigente del producto. */
  readonly cpp: string;
}

const tieneFaltante = (l: LineaConDiferencia) => (l.controlaSerie ? l.seriesFaltantes.length > 0 : dec(l.diferencia).isNegative());
const tieneSobrante = (l: LineaConDiferencia) => (l.controlaSerie ? l.seriesSobrantes.length > 0 : dec(l.diferencia).gt(0));

/**
 * Motivo de cada diferencia: los faltantes lo exigen (merma, rotura, robo o error de digitación);
 * un sobrante solo se explica por error de digitación. Sin diferencia no hay motivo.
 */
export function asignarMotivos(lineas: readonly LineaConDiferencia[], motivos: ReadonlyMap<string, MotivoDiferencia>): Result<Map<string, MotivoDiferencia | null>, DomainError> {
  const ajenos = [...motivos.keys()].filter((id) => !lineas.some((l) => l.id === id));
  if (ajenos.length) return err(domainError('VALIDACION', 'Uno de los motivos no corresponde a una línea del conteo'));
  const r = new Map<string, MotivoDiferencia | null>();
  for (const l of lineas) {
    const m = motivos.get(l.id);
    if (tieneFaltante(l)) {
      if (!m) return err(domainError('VALIDACION', `Indique el motivo del faltante de ${l.sku}`, { lineaId: l.id }));
      r.set(l.id, m);
    } else if (tieneSobrante(l)) {
      if (m && m !== 'ERROR_DIGITACION') return err(domainError('VALIDACION', `El sobrante de ${l.sku} solo se explica por error de digitación`, { lineaId: l.id }));
      r.set(l.id, 'ERROR_DIGITACION');
    } else {
      if (m) return err(domainError('VALIDACION', `${l.sku} no tiene diferencia: no lleva motivo`, { lineaId: l.id }));
      r.set(l.id, null);
    }
  }
  return ok(r);
}

export interface LineaPlanAjuste {
  readonly conteoLineaId: string;
  readonly productoId: string;
  /** Con signo: + sobrante (entra), − faltante (sale). Unidad base. */
  readonly cantidadBase: string;
  readonly series: readonly string[];
  /** Solo sobrantes sin costo promedio: lo fija quien aprueba. Sin él, entra al CPP. */
  readonly costoUnitario?: string;
}

/**
 * Agrupa las diferencias en un ajuste por motivo. Un producto con serie puede tener faltantes
 * y sobrantes a la vez (números cambiados): sale lo que falta y entra lo que sobra.
 */
export function planAjustes(
  lineas: readonly LineaConDiferencia[],
  motivos: ReadonlyMap<string, MotivoDiferencia | null>,
  costos: ReadonlyMap<string, string>,
): Result<Map<MotivoDiferencia, LineaPlanAjuste[]>, DomainError> {
  const grupos = new Map<MotivoDiferencia, LineaPlanAjuste[]>();
  const agregar = (m: MotivoDiferencia, l: LineaPlanAjuste) => grupos.set(m, [...(grupos.get(m) ?? []), l]);
  const usados = new Set<string>();
  for (const l of lineas) {
    const motivo = motivos.get(l.id);
    if (!motivo) continue;
    if (tieneFaltante(l)) {
      const cantidadBase = l.controlaSerie ? String(-l.seriesFaltantes.length) : l.diferencia;
      agregar(motivo, { conteoLineaId: l.id, productoId: l.productoId, cantidadBase, series: l.controlaSerie ? l.seriesFaltantes : [] });
    }
    if (tieneSobrante(l)) {
      const costo = costos.get(l.productoId);
      if (costo === undefined && !dec(l.cpp).gt(0)) {
        return err(domainError('VALIDACION', `Asigne el costo unitario del sobrante de ${l.sku}: no tiene costo promedio`, { productoId: l.productoId }));
      }
      if (costo !== undefined) usados.add(l.productoId);
      const cantidadBase = l.controlaSerie ? String(l.seriesSobrantes.length) : l.diferencia;
      agregar('ERROR_DIGITACION', {
        conteoLineaId: l.id,
        productoId: l.productoId,
        cantidadBase,
        series: l.controlaSerie ? l.seriesSobrantes : [],
        ...(costo === undefined ? {} : { costoUnitario: costo }),
      });
    }
  }
  if ([...costos.keys()].some((id) => !usados.has(id))) return err(domainError('VALIDACION', 'Solo se asigna costo a productos con sobrante'));
  return ok(grupos);
}

/** IRA: porcentaje de líneas cuyo conteo final quedó dentro de la tolerancia. */
export function indiceExactitud(lineas: readonly { readonly exacta: boolean | null }[]): { lineas: number; exactas: number; ira: string | null } {
  const evaluadas = lineas.filter((l) => l.exacta !== null);
  const exactas = evaluadas.filter((l) => l.exacta).length;
  return {
    lineas: evaluadas.length,
    exactas,
    ira: evaluadas.length ? dec(exactas).times(CIEN).div(evaluadas.length).toDecimalPlaces(2).toFixed(2) : null,
  };
}

/** Descripción legible del alcance para listas y documentos. */
export function describirAlcance(a: {
  readonly urgente: boolean;
  readonly clases: readonly string[];
  readonly categorias: readonly string[];
  readonly pasillos: readonly string[];
  readonly productos: number;
  readonly soloVencidos: boolean;
}): string {
  const partes: string[] = [];
  if (a.urgente) partes.push('Urgente');
  if (a.clases.length) partes.push(`Clase ${a.clases.join(', ')}`);
  if (a.categorias.length) partes.push(a.categorias.length === 1 ? (a.categorias[0] as string) : `${a.categorias.length} categorías`);
  if (a.pasillos.length) partes.push(`Pasillo ${a.pasillos.join(', ')}`);
  if (a.productos) partes.push(`${a.productos} producto${a.productos === 1 ? '' : 's'} puntual${a.productos === 1 ? '' : 'es'}`);
  if (a.soloVencidos) partes.push('según frecuencia');
  return partes.length ? partes.join(' · ') : 'Toda la bodega';
}