import { CIEN, Decimal, type DecimalInput, costoUnitario, dec } from './decimal';
import { type DomainError, domainError } from './errors';
import { type Result, err, ok } from './result';

export type ValidacionPrecio =
  | { readonly estado: 'PERMITIDO' }
  | { readonly estado: 'REQUIERE_APROBACION'; readonly precioMinimo: Decimal };

/**
 * RF-12 + CB-07 barrera 4.
 *  · Precio neto < CPP            ⇒ BLOQUEO DURO (ni un supervisor puede vender bajo costo).
 *  · CPP ≤ precio < margen mínimo ⇒ exige aprobación por PIN de supervisor (RF-01).
 *  · precio ≥ CPP·(1+m%)          ⇒ permitido.
 * El precio SIEMPRE lo calcula el servidor; nunca se confía en el cliente.
 */
export function validarPrecioContraCosto(
  precioNetoBase: DecimalInput,
  cpp: DecimalInput,
  margenMinimoPct: DecimalInput,
): Result<ValidacionPrecio, DomainError> {
  const precio = dec(precioNetoBase);
  const costo = dec(cpp);
  if (precio.isNegative() || costo.isNegative()) return err(domainError('VALIDACION', 'Precio o costo negativos'));
  if (precio.lt(costo)) {
    return err(domainError('PRECIO_BAJO_COSTO', 'El precio neto es inferior al costo promedio vigente'));
  }
  const minimo = costoUnitario(costo.times(new Decimal(1).plus(dec(margenMinimoPct).div(CIEN))));
  return ok(precio.lt(minimo) ? { estado: 'REQUIERE_APROBACION', precioMinimo: minimo } : { estado: 'PERMITIDO' });
}

/** Precio neto tras descuento porcentual (base para validar margen). */
export function precioConDescuento(precio: DecimalInput, descuentoPct: DecimalInput): Result<Decimal, DomainError> {
  const d = dec(descuentoPct);
  if (d.isNegative() || d.gt(CIEN)) return err(domainError('VALIDACION', 'Descuento fuera de rango (0–100 %)'));
  return ok(costoUnitario(dec(precio).times(CIEN.minus(d)).div(CIEN)));
}
