/**
 * RF-11 · Ajustes de inventario: solo afectan el Kardex tras la aprobación administrativa,
 * con motivo tipificado. La carga de saldos iniciales usa el mismo flujo.
 */
import { type Decimal, type DomainError, type Result, dec, domainError, err, ok } from '@nohemi/domain-core';
import type { Naturaleza } from './kardex';

export type MotivoAjusteManual = 'INVENTARIO_INICIAL' | 'ERROR_DIGITACION' | 'MERMA' | 'ROTURA' | 'ROBO';
export type TipoKardexAjuste = 'ENTRADA_AJUSTE' | 'SALIDA_AJUSTE' | 'SALIDA_AVERIA';

/** Sentido que admite cada motivo: los faltantes se explican con merma, rotura o robo. */
const SENTIDO: Readonly<Record<MotivoAjusteManual, 'ENTRADA' | 'SALIDA' | 'AMBOS'>> = {
  INVENTARIO_INICIAL: 'ENTRADA',
  ERROR_DIGITACION: 'AMBOS',
  MERMA: 'SALIDA',
  ROTURA: 'SALIDA',
  ROBO: 'SALIDA',
};

export const NOMBRE_MOTIVO: Readonly<Record<MotivoAjusteManual, string>> = {
  INVENTARIO_INICIAL: 'Inventario inicial',
  ERROR_DIGITACION: 'Error de digitación',
  MERMA: 'Merma',
  ROTURA: 'Rotura o avería',
  ROBO: 'Robo o pérdida',
};

/** Tipo de movimiento en el Kardex según motivo y sentido. */
export const tipoKardexAjuste = (motivo: MotivoAjusteManual, naturaleza: Naturaleza): TipoKardexAjuste =>
  naturaleza === 'ENTRADA' ? 'ENTRADA_AJUSTE' : motivo === 'ROTURA' ? 'SALIDA_AVERIA' : 'SALIDA_AJUSTE';

export interface LineaPropuesta {
  readonly productoId: string;
  /** Con signo, en unidad base: + entra, − sale. */
  readonly cantidadBase: string;
  /** Solo líneas que entran; null = lo asigna quien aprueba. */
  readonly costoUnitario: string | null;
  readonly series: readonly string[];
}

export interface ProductoAjustable {
  readonly id: string;
  readonly sku: string;
  readonly estado: string;
  readonly esKit: boolean;
  readonly controlaSerie: boolean;
  readonly decimales: number;
  /** Ya tiene movimientos de Kardex en la bodega del ajuste. */
  readonly conMovimientos: boolean;
}

export interface SerieRegistrada {
  readonly productoId: string;
  readonly numero: string;
  readonly estado: string;
  readonly bodegaId: string | null;
}

export interface ContextoPropuesta {
  readonly bodegaId: string;
  readonly productos: ReadonlyMap<string, ProductoAjustable>;
  /** Clave `${productoId}|${numero}`. */
  readonly series: ReadonlyMap<string, SerieRegistrada>;
}

const errorLinea = (i: number, mensaje: string): DomainError => domainError('VALIDACION', mensaje, { linea: i + 1 });

/** Valida la propuesta completa (lo que se pueda saber antes de aprobar). */
export function validarPropuesta(motivo: MotivoAjusteManual, lineas: readonly LineaPropuesta[], ctx: ContextoPropuesta): Result<void, DomainError> {
  const vistos = new Set<string>();
  for (const [i, l] of lineas.entries()) {
    const p = ctx.productos.get(l.productoId);
    if (!p) return err(domainError('NO_ENCONTRADO', 'Uno de los productos no existe', { linea: i + 1 }));
    if (vistos.has(p.id)) return err(errorLinea(i, `${p.sku} está repetido: una línea por producto`));
    vistos.add(p.id);
    if (p.esKit) return err(errorLinea(i, `${p.sku} es un kit: ajuste sus componentes`));
    if (p.estado === 'INACTIVO') return err(errorLinea(i, `${p.sku} está inactivo`));

    const cantidad = dec(l.cantidadBase);
    if (cantidad.isZero()) return err(errorLinea(i, `La cantidad de ${p.sku} no puede ser cero`));
    if (cantidad.decimalPlaces() > p.decimales) {
      return err(domainError('DECIMALES_NO_PERMITIDOS', `${p.sku} admite ${p.decimales === 0 ? 'solo cantidades enteras' : `hasta ${p.decimales} decimales`}`, { linea: i + 1 }));
    }
    const entra = cantidad.gt(0);
    const sentido = SENTIDO[motivo];
    if ((sentido === 'ENTRADA' && !entra) || (sentido === 'SALIDA' && entra)) {
      return err(errorLinea(i, `«${NOMBRE_MOTIVO[motivo]}» solo admite ${sentido === 'ENTRADA' ? 'entradas' : 'salidas'} (${p.sku})`));
    }
    if (motivo === 'INVENTARIO_INICIAL' && p.conMovimientos) {
      return err(errorLinea(i, `${p.sku} ya tiene movimientos en esta bodega: corrija con un ajuste por error de digitación`));
    }
    if (!entra && l.costoUnitario !== null) return err(errorLinea(i, `Las salidas de ${p.sku} se valoran al costo promedio: no lleve costo`));

    const r = validarSeries(i, p, cantidad, l.series, entra, ctx);
    if (!r.ok) return r;
  }
  return ok(undefined);
}

function validarSeries(i: number, p: ProductoAjustable, cantidad: Decimal, series: readonly string[], entra: boolean, ctx: ContextoPropuesta): Result<void, DomainError> {
  if (!p.controlaSerie) {
    return series.length > 0 ? err(errorLinea(i, `${p.sku} no controla número de serie`)) : ok(undefined);
  }
  const unidades = cantidad.abs();
  if (!unidades.isInteger() || !unidades.equals(series.length)) {
    return err(errorLinea(i, `${p.sku} controla serie: registre un número por unidad (${unidades.toString()} unidades, ${series.length} series)`));
  }
  if (new Set(series).size !== series.length) return err(errorLinea(i, `${p.sku} tiene números de serie repetidos`));
  for (const numero of series) {
    const s = ctx.series.get(`${p.id}|${numero}`);
    if (entra && s && s.estado === 'EN_STOCK') return err(errorLinea(i, `La serie ${numero} de ${p.sku} ya está en inventario`));
    if (entra && s && s.estado === 'VENDIDA') return err(errorLinea(i, `La serie ${numero} de ${p.sku} figura vendida: reingrésela por devolución`));
    if (!entra && (!s || s.estado !== 'EN_STOCK' || s.bodegaId !== ctx.bodegaId)) {
      return err(errorLinea(i, `La serie ${numero} de ${p.sku} no está en el inventario de esta bodega`));
    }
  }
  return ok(undefined);
}

/**
 * Costo final de cada línea al aprobar. Las salidas van al CPP (lo pone el motor de Kardex).
 * Las entradas usan, en orden: el costo que fija quien aprueba, el propuesto o el CPP vigente;
 * el inventario inicial exige costo explícito.
 */
export function costosDeAprobacion(
  motivo: MotivoAjusteManual,
  lineas: readonly (LineaPropuesta & { readonly sku: string; readonly cpp: string })[],
  costosAprobador: ReadonlyMap<string, string>,
): Result<Map<string, string | undefined>, DomainError> {
  const r = new Map<string, string | undefined>();
  for (const l of lineas) {
    if (dec(l.cantidadBase).isNegative()) {
      r.set(l.productoId, undefined);
      continue;
    }
    const explicito = costosAprobador.get(l.productoId) ?? l.costoUnitario;
    if (explicito !== null && explicito !== undefined) {
      r.set(l.productoId, explicito);
      continue;
    }
    if (motivo === 'INVENTARIO_INICIAL' || dec(l.cpp).isZero()) {
      return err(domainError('VALIDACION', `Asigne el costo unitario de ${l.sku}${motivo === 'INVENTARIO_INICIAL' ? ' (inventario inicial)' : ': no tiene costo promedio'}`, { sku: l.sku }));
    }
    r.set(l.productoId, l.cpp);
  }
  return ok(r);
}

/** Estado de la serie después del ajuste. */
export const estadoSerieTrasAjuste = (entra: boolean): 'EN_STOCK' | 'DADA_DE_BAJA' => (entra ? 'EN_STOCK' : 'DADA_DE_BAJA');