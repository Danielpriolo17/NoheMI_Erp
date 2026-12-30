/**
 * Motor del Kardex valorizado (RF-09) con Costo Promedio Ponderado (CPP) por producto.
 * Compone las reglas de @nohemi/domain-core (saldo tridimensional, CPP y costo de salida);
 * el repositorio bloquea las filas (CB-04) y persiste el resultado.
 *
 * El saldo del Kardex es la existencia propia (disponible + reservado): lo que está en
 * custodia ya fue vendido. El CPP se pondera sobre la existencia propia de toda la empresa.
 */
import {
  type Decimal, type DomainError, type Result, type SaldoInventario, cantidad, costoSalida, costoUnitario, dec, dinero, domainError, err,
    expresarEnEmpaques, facturar, ingresar, ok, recalcularCpp, retirar, 
} from '@nohemi/domain-core';

export type Naturaleza = 'ENTRADA' | 'SALIDA';

/** Saldo de un producto en una bodega (espejo de inventario_saldo). */
export interface SaldoBodega {
  readonly fisico: string;
  readonly disponible: string;
  readonly reservado: string;
  readonly custodia: string;
  readonly bloqueadoVenta: boolean;
}

/** Estado de costo del producto en toda la empresa (el CPP es único por SKU). */
export interface CostoProducto {
  readonly sku: string;
  readonly cpp: string;
  /** Existencia propia (disponible + reservado) sumada en todas las bodegas. */
  readonly existenciaTotal: string;
}

export interface MovimientoSolicitado {
  readonly naturaleza: Naturaleza;
  /** En unidad base, > 0, hasta 4 decimales. */
  readonly cantidad: string;
  /** Costo unitario para entradas; si se omite, se usa el CPP vigente. */
  readonly costoUnitario?: string;
  /**
   * Solo salidas por venta (RF-14/RF-15): lo facturado deja de ser existencia propia y pasa a
   * custodia hasta su salida física; el físico no cambia. Respeta el bloqueo por faltante (CB-02).
   */
  readonly aCustodia?: boolean;
}

export interface ResultadoMovimiento {
  /** Existencia propia antes y después (columnas saldo_anterior / saldo_nuevo del Kardex). */
  readonly saldoAnterior: string;
  readonly saldoNuevo: string;
  readonly saldo: SaldoBodega;
  readonly costoUnitario: string;
  readonly costoTotal: string;
  readonly cppAnterior: string;
  readonly cppNuevo: string;
  readonly existenciaTotalNueva: string;
}

const aDecimal = (s: SaldoBodega): SaldoInventario => ({
  fisico: dec(s.fisico),
  disponible: dec(s.disponible),
  reservado: dec(s.reservado),
  custodia: dec(s.custodia),
  bloqueadoVenta: s.bloqueadoVenta,
});
const aTexto = (s: SaldoInventario): SaldoBodega => ({
  fisico: s.fisico.toString(),
  disponible: s.disponible.toString(),
  reservado: s.reservado.toString(),
  custodia: s.custodia.toString(),
  bloqueadoVenta: s.bloqueadoVenta,
});
const propia = (s: SaldoInventario): Decimal => s.disponible.plus(s.reservado);

/**
 * Aplica un movimiento:
 *  · ENTRADA: suma físico y disponible; CPP = (Q·CPP + q·c) ÷ (Q + q). Sin existencia previa, CPP = c.
 *  · SALIDA: se valora al CPP vigente (no lo cambia) y nunca deja el disponible en negativo (CB-02).
 */
export function aplicarMovimiento(saldo: SaldoBodega, producto: CostoProducto, mov: MovimientoSolicitado): Result<ResultadoMovimiento, DomainError> {
  const q = dec(mov.cantidad);
  if (!q.equals(cantidad(q))) return err(domainError('DECIMALES_NO_PERMITIDOS', 'La cantidad admite hasta 4 decimales'));
  const antes = aDecimal(saldo);
  const cpp = dec(producto.cpp);
  const total = dec(producto.existenciaTotal);

    if (mov.naturaleza === 'SALIDA') {
    const r = mov.aCustodia ? facturar(antes, q) : retirar(antes, q);
    if (!r.ok) {
      if (r.error.codigo !== 'STOCK_INSUFICIENTE') return r;
      return err(
        domainError('STOCK_INSUFICIENTE', `${producto.sku}: hay ${antes.disponible.toString()} disponibles y se pidieron ${q.toString()}`, {
          sku: producto.sku,
          disponible: antes.disponible.toString(),
          solicitado: q.toString(),
        }),
      );
    }
    return ok({
      saldoAnterior: propia(antes).toString(),
      saldoNuevo: propia(r.value).toString(),
      saldo: aTexto(r.value),
      costoUnitario: costoUnitario(cpp).toString(),
      costoTotal: costoSalida(q, cpp).toString(),
      cppAnterior: cpp.toString(),
      cppNuevo: cpp.toString(),
      existenciaTotalNueva: total.minus(q).toString(),
    });
  }

  const costo = mov.costoUnitario === undefined ? cpp : dec(mov.costoUnitario);
  const r = ingresar(antes, q);
  if (!r.ok) return r;
  const nuevoCpp = total.lte(0) ? (costo.isNegative() ? err(domainError('VALIDACION', 'El costo unitario no puede ser negativo')) : ok(costoUnitario(costo))) : recalcularCpp({ cantidad: total, cpp }, { cantidadBase: q, costoUnitarioBase: costo });
  if (!nuevoCpp.ok) return nuevoCpp;
  return ok({
    saldoAnterior: propia(antes).toString(),
    saldoNuevo: propia(r.value).toString(),
    saldo: aTexto(r.value),
    costoUnitario: costoUnitario(costo).toString(),
    costoTotal: dinero(q.times(costo)).toString(),
    cppAnterior: cpp.toString(),
    cppNuevo: nuevoCpp.value.toString(),
    existenciaTotalNueva: total.plus(q).toString(),
  });
}

/**
 * RF-06 · Saldo en empaques equivalentes: 1.250 M con ROLLO × 100 → «12 ROLLO + 50 M».
 * Solo cuentan los empaques de factor entero mayor que 1; el resto queda en unidad base.
 */
export function equivalencias(cantidadBase: string, unidadBase: string, presentaciones: readonly { readonly codigo: string; readonly factor: string }[]): string {
  const unidades = [
    { codigo: unidadBase, factorABase: 1, decimalesPermitidos: 4, esVenta: true, esCompra: true },
    ...presentaciones
      .filter((p) => dec(p.factor).gt(1) && dec(p.factor).isInteger())
      .map((p) => ({ codigo: p.codigo, factorABase: p.factor, decimalesPermitidos: 0, esVenta: true, esCompra: true })),
  ];
  const partes = expresarEnEmpaques(cantidadBase, unidades);
  if (partes.length === 0) return `0 ${unidadBase}`;
  return partes.map((p) => `${p.cantidad.toString().replace('.', ',')} ${p.codigo}`).join(' + ');
}

/** Valor del inventario: cantidad × CPP, en pesos con 2 decimales. */
export const valorizar = (cantidadBase: string, cpp: string): string => dinero(dec(cantidadBase).times(dec(cpp))).toString();