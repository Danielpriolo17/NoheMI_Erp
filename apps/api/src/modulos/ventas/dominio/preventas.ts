/**
 * RF-14a · Reglas de la preventa de mostrador: vigencia del ticket, quién la ve, la anula o la
 * cobra, totales y la alerta temprana de existencias (el cobro vuelve a validar con bloqueo, CB-04).
 */
import type { EstadoPreventa, PermisosPreventa } from '@nohemi/contracts';
import { CERO, type DomainError, type Result, dec, dinero, domainError, err, ok } from '@nohemi/domain-core';
import type { SesionPermisos } from './clientes';

/** Una preventa ABIERTA cuyo ticket expiró se muestra (y se trata) como VENCIDA. */
export const estadoVistaPreventa = (estado: EstadoPreventa, expiraEn: Date, ahora: Date): EstadoPreventa =>
  estado === 'ABIERTA' && expiraEn.getTime() <= ahora.getTime() ? 'VENCIDA' : estado;

const tiene = (s: SesionPermisos, p: string) => s.permisos[p] !== undefined;
const amplio = (s: SesionPermisos, p: string) => tiene(s, p) && s.permisos[p] !== 'PROPIO';

/**
 * El vendedor (alcance PROPIO) ve sus preventas; la caja ve la fila de su sede porque cobra los
 * tickets de cualquier vendedor; quien consulta con alcance de sede o global, todas.
 */
export const veTodasPreventas = (s: SesionPermisos): boolean =>
  tiene(s, 'facturacion:crear') || amplio(s, 'cotizaciones:leer') || amplio(s, 'facturacion:leer');

/**
 * Anula el vendedor que la creó, la caja (el cliente desistió en la fila) o quien anula
 * cotizaciones; se cobra en caja. Solo mientras está abierta y vigente.
 */
export function permisosPreventa(s: SesionPermisos, p: { vendedorId: string; estado: EstadoPreventa }): PermisosPreventa {
  const abierta = p.estado === 'ABIERTA';
  const propia = p.vendedorId === s.usuarioId && tiene(s, 'cotizaciones:crear');
  return {
    anular: abierta && (propia || tiene(s, 'facturacion:crear') || tiene(s, 'cotizaciones:anular')),
    cobrar: abierta && tiene(s, 'facturacion:crear'),
  };
}

export function totalesPreventa(lineas: readonly { subtotal: string; iva: string }[]) {
  const subtotal = dinero(lineas.reduce((t, l) => t.plus(dec(l.subtotal)), CERO));
  const impuestos = dinero(lineas.reduce((t, l) => t.plus(dec(l.iva)), CERO));
  return { subtotal: subtotal.toFixed(2), impuestos: impuestos.toFixed(2), total: subtotal.plus(impuestos).toFixed(2) };
}

export interface Existencia {
  readonly disponible: string;
  readonly bloqueado: boolean;
}

/** Clave producto × bodega de los mapas de existencias. */
export const clavePar = (productoId: string, bodegaId: string): string => `${productoId}|${bodegaId}`;

/**
 * Suma lo pedido por producto y bodega (varias presentaciones del mismo SKU) y lo compara con el
 * disponible. CB-02: un SKU bloqueado por faltante confirmado no se vende.
 */
export function validarExistencias(
  lineas: readonly { readonly productoId: string; readonly bodegaId: string; readonly sku: string; readonly cantidadBase: string }[],
  existencias: ReadonlyMap<string, Existencia>,
): Result<true, DomainError> {
  const pedido = new Map<string, { sku: string; cantidad: ReturnType<typeof dec> }>();
  for (const l of lineas) {
    const k = clavePar(l.productoId, l.bodegaId);
    const previo = pedido.get(k);
    pedido.set(k, { sku: l.sku, cantidad: (previo?.cantidad ?? CERO).plus(dec(l.cantidadBase)) });
  }
  for (const [k, p] of pedido) {
    const e = existencias.get(k) ?? { disponible: '0', bloqueado: false };
    if (e.bloqueado) return err(domainError('SKU_BLOQUEADO', `${p.sku} está bloqueado para la venta por un faltante en bodega (conteo pendiente)`, { sku: p.sku }));
    if (dec(e.disponible).lt(p.cantidad)) {
      return err(
        domainError('STOCK_INSUFICIENTE', `${p.sku}: hay ${dec(e.disponible).toString()} disponibles y se piden ${p.cantidad.toString()}`, {
          sku: p.sku,
          disponible: dec(e.disponible).toString(),
          solicitado: p.cantidad.toString(),
        }),
      );
    }
  }
  return ok(true);
}