import { CERO, type Decimal, type DecimalInput, dec, minDecimal } from './decimal';
import { type DomainError, domainError } from './errors';
import { type Result, err, ok } from './result';

/**
 * Inventario tridimensional por SKU × bodega (espejo puro de `inventario_saldo`).
 *
 *   existencia propia (Kardex) = disponible + reservado
 *   físico (estantería/patio)  = disponible + reservado + custodia
 *
 * Regla unificada: al FACTURAR toda la cantidad pasa de disponible a custodia
 * (mercancía vendida aún dentro de la ferretería). La SALIDA FÍSICA (portería,
 * despacho o vale de retiro parcial) rebaja custodia y físico. Así, entrega
 * inmediata, domicilio y entrega parcial comparten el mismo modelo (RF-15).
 */
export interface SaldoInventario {
  readonly fisico: Decimal;
  readonly disponible: Decimal;
  readonly reservado: Decimal;
  readonly custodia: Decimal;
  readonly bloqueadoVenta: boolean;
}

export const saldoVacio = (): SaldoInventario => ({
  fisico: CERO,
  disponible: CERO,
  reservado: CERO,
  custodia: CERO,
  bloqueadoVenta: false,
});

export function validarSaldo(s: SaldoInventario): Result<SaldoInventario, DomainError> {
  if ([s.fisico, s.disponible, s.reservado, s.custodia].some((x) => x.isNegative())) {
    return err(domainError('INVARIANTE_INVENTARIO', 'Saldo de inventario negativo'));
  }
  if (!s.fisico.eq(s.disponible.plus(s.reservado).plus(s.custodia))) {
    return err(domainError('INVARIANTE_INVENTARIO', 'Físico ≠ disponible + reservado + custodia'));
  }
  return ok(s);
}

const positiva = (q: DecimalInput): Result<Decimal, DomainError> => {
  const d = dec(q);
  return d.gt(0) ? ok(d) : err(domainError('VALIDACION', 'La cantidad debe ser mayor que cero'));
};

const aplicar = (s: SaldoInventario, cambio: Partial<SaldoInventario>): Result<SaldoInventario, DomainError> =>
  validarSaldo({ ...s, ...cambio });

/** Entrada física valorizada (recepción aprobada, traslado recibido, ajuste positivo). */
export function ingresar(s: SaldoInventario, q: DecimalInput): Result<SaldoInventario, DomainError> {
  const c = positiva(q);
  if (!c.ok) return c;
  return aplicar(s, { fisico: s.fisico.plus(c.value), disponible: s.disponible.plus(c.value) });
}

/** Reserva temporal de cotización (RF-13). */
export function reservar(s: SaldoInventario, q: DecimalInput): Result<SaldoInventario, DomainError> {
  const c = positiva(q);
  if (!c.ok) return c;
  if (s.disponible.lt(c.value)) return insuficiente(s, c.value);
  return aplicar(s, { disponible: s.disponible.minus(c.value), reservado: s.reservado.plus(c.value) });
}

export function liberarReserva(s: SaldoInventario, q: DecimalInput): Result<SaldoInventario, DomainError> {
  const c = positiva(q);
  if (!c.ok) return c;
  if (s.reservado.lt(c.value)) return err(domainError('VALIDACION', 'La reserva a liberar excede lo reservado'));
  return aplicar(s, { disponible: s.disponible.plus(c.value), reservado: s.reservado.minus(c.value) });
}

/**
 * Facturación (RF-14/RF-15, CB-02, CB-04): exige SKU no bloqueado y disponible
 * suficiente; `desdeReserva` consume primero la reserva de la cotización.
 */
export function facturar(s: SaldoInventario, q: DecimalInput, desdeReserva: DecimalInput = 0): Result<SaldoInventario, DomainError> {
  const c = positiva(q);
  if (!c.ok) return c;
  if (s.bloqueadoVenta) return err(domainError('SKU_BLOQUEADO', 'SKU bloqueado para venta por faltante confirmado en bodega (CB-02)'));
  const r = minDecimal([dec(desdeReserva), c.value]);
  if (s.reservado.lt(r)) return err(domainError('VALIDACION', 'La reserva indicada excede lo reservado'));
  const delDisponible = c.value.minus(r);
  if (s.disponible.lt(delDisponible)) return insuficiente(s, delDisponible);
  return aplicar(s, {
    disponible: s.disponible.minus(delDisponible),
    reservado: s.reservado.minus(r),
    custodia: s.custodia.plus(c.value),
  });
}

/** Salida física validada (portería / despacho / vale de retiro parcial). */
export function registrarSalidaFisica(s: SaldoInventario, q: DecimalInput): Result<SaldoInventario, DomainError> {
  const c = positiva(q);
  if (!c.ok) return c;
  if (s.custodia.lt(c.value)) {
    return err(domainError('CUSTODIA_EXCEDIDA', 'Nunca se entrega más de lo facturado pendiente', { pendiente: s.custodia.toString() }));
  }
  return aplicar(s, { custodia: s.custodia.minus(c.value), fisico: s.fisico.minus(c.value) });
}

/** CB-06: el cliente desiste del saldo en custodia ⇒ vuelve a disponible sin reingreso físico. */
export function cancelarCustodia(s: SaldoInventario, q: DecimalInput): Result<SaldoInventario, DomainError> {
  const c = positiva(q);
  if (!c.ok) return c;
  if (s.custodia.lt(c.value)) return err(domainError('CUSTODIA_EXCEDIDA', 'La cancelación excede el saldo en custodia'));
  return aplicar(s, { custodia: s.custodia.minus(c.value), disponible: s.disponible.plus(c.value) });
}

/** Salida sin venta (merma de corte, avería, ajuste negativo, traslado). */
export function retirar(s: SaldoInventario, q: DecimalInput): Result<SaldoInventario, DomainError> {
  const c = positiva(q);
  if (!c.ok) return c;
  if (s.disponible.lt(c.value)) return insuficiente(s, c.value);
  return aplicar(s, { disponible: s.disponible.minus(c.value), fisico: s.fisico.minus(c.value) });
}

/** CB-02: el bodeguero confirma 0 unidades al alistar ⇒ bloquear el SKU y ordenar conteo urgente. */
export function bloquearPorStockFantasma(s: SaldoInventario): SaldoInventario {
  return { ...s, bloqueadoVenta: true };
}

function insuficiente(s: SaldoInventario, solicitado: Decimal): Result<never, DomainError> {
  return err(
    domainError('STOCK_INSUFICIENTE', 'Stock disponible insuficiente', {
      disponible: s.disponible.toString(),
      solicitado: solicitado.toString(),
    }),
  );
}

