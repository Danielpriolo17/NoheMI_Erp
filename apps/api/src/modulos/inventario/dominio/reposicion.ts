/**
 * RF-08 / RF-09 · Reposición: nivel de stock por bodega, punto de reorden y cantidad
 * sugerida de compra. Funciones puras sobre cantidades en unidad base.
 *
 *   consumo diario  = salidas por venta y merma de los últimos N días ÷ N
 *   punto de reorden = mínimo + consumo diario × días de reposición
 *   objetivo         = máximo (si existe) o reorden + un ciclo de consumo (al menos 2 × mínimo)
 *   sugerido         = objetivo − (disponible + por recibir), redondeado hacia arriba al empaque de compra
 */
import { Decimal, cantidad, dec } from '@nohemi/domain-core';

export type NivelStock = 'AGOTADO' | 'BAJO_MINIMO' | 'REORDEN' | 'SOBRE_MAXIMO' | 'NORMAL' | 'SIN_PARAMETROS';

export interface ParametrosStock {
  readonly stockMinimo: string;
  readonly stockMaximo: string;
  readonly diasReposicion: number;
}

export interface SituacionStock {
  readonly fisico: string;
  readonly disponible: string;
  /** Pedido en órdenes de compra aprobadas sin recibir (Hito 2.3). */
  readonly porRecibir: string;
  readonly consumoDiario: string;
}

/** Prioridad para ordenar el tablero: lo más urgente primero. */
export const PRIORIDAD_NIVEL: Readonly<Record<NivelStock, number>> = {
  AGOTADO: 0,
  BAJO_MINIMO: 1,
  REORDEN: 2,
  SOBRE_MAXIMO: 3,
  NORMAL: 4,
  SIN_PARAMETROS: 5,
};

export const tieneParametros = (p: ParametrosStock): boolean => dec(p.stockMinimo).gt(0) || dec(p.stockMaximo).gt(0) || p.diasReposicion > 0;

export const consumoDiario = (salidasPeriodo: string, dias: number): string => cantidad(dec(salidasPeriodo).div(Math.max(1, dias))).toString();

export function puntoReorden(p: ParametrosStock, consumo: string): Decimal {
  return cantidad(dec(p.stockMinimo).plus(dec(consumo).times(p.diasReposicion)));
}

/** Nivel de stock de un producto en una bodega. Las alertas miran el disponible (lo vendible hoy). */
export function clasificarStock(p: ParametrosStock, s: SituacionStock): NivelStock {
  if (!tieneParametros(p)) return 'SIN_PARAMETROS';
  const disponible = dec(s.disponible);
  const minimo = dec(p.stockMinimo);
  const maximo = dec(p.stockMaximo);
  const reorden = puntoReorden(p, s.consumoDiario);
  if (maximo.gt(0) && dec(s.fisico).gt(maximo)) return 'SOBRE_MAXIMO';
  if (disponible.lte(0) && reorden.gt(0)) return 'AGOTADO';
  if (minimo.gt(0) && disponible.lte(minimo)) return 'BAJO_MINIMO';
  // Lo ya pedido cuenta para el reorden (no se vuelve a sugerir)
  if (reorden.gt(0) && disponible.plus(dec(s.porRecibir)).lte(reorden)) return 'REORDEN';
  return 'NORMAL';
}

export interface Sugerencia {
  readonly puntoReorden: string;
  readonly objetivo: string;
  /** En unidad base, ya redondeado al empaque de compra. */
  readonly base: string;
  /** Empaques de compra (null si se compra en unidad base). */
  readonly empaques: string | null;
  /** Días que alcanza lo disponible al ritmo actual (null sin consumo). */
  readonly coberturaDias: string | null;
}

/**
 * Cantidad a pedir para volver al objetivo. null si no hay que pedir.
 * `factorCompra`: unidades base por empaque de compra (ROLLO × 100 → "100"); null = unidad base.
 */
export function sugerirCompra(p: ParametrosStock, s: SituacionStock, factorCompra: string | null, decimalesUnidad: number): Sugerencia | null {
  const nivel = clasificarStock(p, s);
  if (nivel !== 'AGOTADO' && nivel !== 'BAJO_MINIMO' && nivel !== 'REORDEN') return null;
  const consumo = dec(s.consumoDiario);
  const minimo = dec(p.stockMinimo);
  const maximo = dec(p.stockMaximo);
  const reorden = puntoReorden(p, s.consumoDiario);
  const ciclo = consumo.times(p.diasReposicion);
  const objetivo = maximo.gt(0) ? Decimal.max(maximo, reorden) : Decimal.max(reorden.plus(ciclo), minimo.times(2));
  const faltante = objetivo.minus(dec(s.disponible)).minus(dec(s.porRecibir));
  if (faltante.lte(0)) return null;

  let base: Decimal;
  let empaques: Decimal | null = null;
  if (factorCompra && dec(factorCompra).gt(1)) {
    empaques = faltante.div(dec(factorCompra)).ceil();
    base = empaques.times(dec(factorCompra));
  } else {
    base = faltante.toDecimalPlaces(decimalesUnidad, Decimal.ROUND_UP);
  }
  return {
    puntoReorden: reorden.toString(),
    objetivo: cantidad(objetivo).toString(),
    base: cantidad(base).toString(),
    empaques: empaques?.toString() ?? null,
    coberturaDias: consumo.gt(0) ? dec(s.disponible).div(consumo).toDecimalPlaces(1, Decimal.ROUND_DOWN).toString() : null,
  };
}