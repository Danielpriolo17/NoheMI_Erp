import { CERO, Decimal, ESCALA, type DecimalInput, costoUnitario, dec, dinero, minDecimal } from './decimal';
import { type DomainError, domainError } from './errors';
import { prorratear } from './prorrateo';
import { type Result, err, ok } from './result';

export interface ComponenteKit {
  readonly productoId: string;
  /** Cantidad del componente por cada kit, en unidad base. */
  readonly cantidadPorKit: DecimalInput;
  /** Precio de lista unitario (base) del componente vendido por separado. */
  readonly precioListaBase: DecimalInput;
}

/** RF-07: kits vendibles = mínimo entero entre componentes (componente sin saldo ⇒ 0). */
export function disponibilidadKit(
  componentes: readonly ComponenteKit[],
  disponible: ReadonlyMap<string, DecimalInput>,
): Result<Decimal, DomainError> {
  if (componentes.length === 0) return err(domainError('KIT_INVALIDO', 'El kit no tiene componentes'));
  if (componentes.some((c) => dec(c.cantidadPorKit).lte(0))) return err(domainError('KIT_INVALIDO', 'Cantidad de componente inválida'));
  return ok(minDecimal(componentes.map((c) => dec(disponible.get(c.productoId) ?? 0).div(dec(c.cantidadPorKit)).floor())));
}

export interface LineaComponente {
  readonly productoId: string;
  readonly cantidadBase: Decimal;
  readonly precioListaBase: Decimal;
  /** Precio unitario prorrateado del paquete (mantiene la rentabilidad real por categoría). */
  readonly precioUnitarioBase: Decimal;
  readonly subtotal: Decimal;
}

/**
 * RF-07: al facturar N kits se explotan sus componentes. El precio promocional se
 * prorratea según el peso del precio de lista de cada componente; la suma de
 * subtotales es exactamente N × precio del kit.
 */
export function explotarKit(
  componentes: readonly ComponenteKit[],
  kitsVendidos: DecimalInput,
  precioKit: DecimalInput,
): Result<LineaComponente[], DomainError> {
  const n = dec(kitsVendidos);
  if (componentes.length === 0) return err(domainError('KIT_INVALIDO', 'El kit no tiene componentes'));
  if (n.lte(0) || !n.isInteger()) return err(domainError('VALIDACION', 'La cantidad de kits debe ser un entero positivo'));
  const totalKits = dinero(dec(precioKit).times(n));
  const reparto = prorratear(
    totalKits,
    componentes.map((c) => ({ clave: c.productoId, peso: dec(c.precioListaBase).times(dec(c.cantidadPorKit)) })),
    ESCALA.DINERO,
  );
  if (!reparto.ok) return reparto;
  return ok(
    componentes.map((c) => {
      const cantidadBase = dec(c.cantidadPorKit).times(n);
      const subtotal = reparto.value.get(c.productoId) ?? CERO;
      return {
        productoId: c.productoId,
        cantidadBase,
        precioListaBase: dec(c.precioListaBase),
        precioUnitarioBase: costoUnitario(subtotal.div(cantidadBase)),
        subtotal,
      };
    }),
  );
}

export interface ResultadoDevolucionKit {
  readonly tipo: 'KITS_COMPLETOS' | 'RECALCULO_PRECIO_LISTA';
  /** Kits completos devueltos (solo en KITS_COMPLETOS). */
  readonly kitsDevueltos: Decimal;
  readonly valorADevolver: Decimal;
}

/**
 * CB-06: no se puede devolver un componente aislado manteniendo el descuento del
 * resto. Si la devolución equivale a k kits completos se reembolsa k/N del total;
 * si no, lo que el cliente conserva se recalcula a precio de lista regular.
 */
export function evaluarDevolucionKit(
  lineas: readonly LineaComponente[],
  componentes: readonly ComponenteKit[],
  devolucion: ReadonlyMap<string, DecimalInput>,
): Result<ResultadoDevolucionKit, DomainError> {
  const porProducto = new Map(componentes.map((c) => [c.productoId, dec(c.cantidadPorKit)]));
  const totalPagado = lineas.reduce((a, l) => a.plus(l.subtotal), CERO);
  const kitsFacturados = (() => {
    const primera = lineas[0];
    const q = primera ? porProducto.get(primera.productoId) : undefined;
    return primera && q ? primera.cantidadBase.div(q) : CERO;
  })();

  for (const [productoId, cantidad] of devolucion) {
    const linea = lineas.find((l) => l.productoId === productoId);
    const q = dec(cantidad);
    if (!linea) return err(domainError('KIT_INVALIDO', 'El producto devuelto no pertenece al kit facturado', { productoId }));
    if (q.isNegative() || q.gt(linea.cantidadBase)) {
      return err(domainError('CUSTODIA_EXCEDIDA', 'No se puede devolver más de lo facturado', { productoId }));
    }
  }

  // ¿Es un múltiplo exacto de kits completos?
  const ratios = lineas.map((l) => dec(devolucion.get(l.productoId) ?? 0).div(porProducto.get(l.productoId) ?? new Decimal(1)));
  const primero = ratios[0] ?? CERO;
  const completos = primero.isInteger() && primero.gt(0) && ratios.every((r) => r.eq(primero));
  if (completos) {
    return ok({
      tipo: 'KITS_COMPLETOS',
      kitsDevueltos: primero,
      valorADevolver: dinero(totalPagado.times(primero).div(kitsFacturados)),
    });
  }

  const valorConservadoLista = lineas.reduce((a, l) => {
    const conservado = l.cantidadBase.minus(dec(devolucion.get(l.productoId) ?? 0));
    return a.plus(conservado.times(l.precioListaBase));
  }, CERO);
  const valor = Decimal.max(CERO, totalPagado.minus(valorConservadoLista));
  return ok({ tipo: 'RECALCULO_PRECIO_LISTA', kitsDevueltos: CERO, valorADevolver: dinero(valor) });
}
