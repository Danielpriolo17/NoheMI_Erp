/**
 * Contratos de preventa de mostrador (RF-14a): el vendedor arma el pedido con la misma liquidación
 * de precios del POS y entrega un ticket con código de barras; el cajero lo escanea y cobra. La
 * preventa no descuenta ni reserva inventario: el stock se valida (y se bloquea) al cobrar (CB-04).
 */
import { z } from 'zod';
import { MAX_LINEAS_LIQUIDACION } from './precios';

const Cantidad = z
  .string()
  .trim()
  .regex(/^\d{1,10}(\.\d{1,4})?$/, 'Cantidad con hasta 4 decimales (use punto)')
  .refine((v) => Number(v) > 0, 'Debe ser mayor que cero');
const Porcentaje = z
  .string()
  .trim()
  .regex(/^\d{1,3}(\.\d{1,2})?$/, 'Porcentaje con hasta 2 decimales')
  .refine((v) => Number(v) < 100, 'Menor que 100 %');

export const EstadoPreventa = z.enum(['ABIERTA', 'COBRADA', 'ANULADA', 'VENCIDA']);
export type EstadoPreventa = z.infer<typeof EstadoPreventa>;

/** Código impreso en el ticket (Code 128): PV + 8 dígitos. */
export const CodigoTicket = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^PV\d{8}$/, 'El ticket tiene la forma PV00000123');

export const LineaPreventaEntrada = z.object({
  productoUnidadId: z.uuid(),
  cantidad: Cantidad,
  descuentoManualPct: Porcentaje.default('0'),
  /** Sin bodega: la de mostrador de la sede. */
  bodegaId: z.uuid().nullable().default(null),
});
export type LineaPreventaEntrada = z.input<typeof LineaPreventaEntrada>;

/** POST /ventas/preventas */
export const DatosPreventa = z
  .object({
    /** Sin cliente: consumidor final (se identifica en caja si pide factura a su nombre). */
    clienteId: z.uuid().nullable().default(null),
    sucursalId: z.uuid({ error: 'Seleccione la sede' }),
    observaciones: z
      .string()
      .trim()
      .max(250, 'Máximo 250 caracteres')
      .transform((v) => (v === '' ? null : v))
      .nullable()
      .default(null),
    lineas: z.array(LineaPreventaEntrada).min(1, 'Agregue al menos un producto').max(MAX_LINEAS_LIQUIDACION, `Máximo ${MAX_LINEAS_LIQUIDACION} productos`),
    /** Autorización «venta:descuento_extra» cuando un descuento supera el libre. */
    aprobacionId: z.uuid().nullable().default(null),
  })
  .superRefine((d, ctx) => {
    const vistos = new Set<string>();
    d.lineas.forEach((l, i) => {
      if (vistos.has(l.productoUnidadId)) ctx.addIssue({ code: 'custom', path: ['lineas', i, 'productoUnidadId'], message: 'La presentación está repetida: sume la cantidad en una sola línea' });
      vistos.add(l.productoUnidadId);
    });
  });
export type DatosPreventa = z.input<typeof DatosPreventa>;
export type DatosPreventaValidados = z.output<typeof DatosPreventa>;

/**
 * Contexto que aprueba el supervisor para descuentos manuales de una venta de mostrador (preventa
 * o cobro directo en caja): el cliente y cada descuento exacto, en orden estable.
 */
export function contextoDescuentosVenta(clienteId: string | null, lineas: readonly { productoUnidadId: string; descuentoManualPct: string }[]) {
  return {
    venta: 'MOSTRADOR',
    clienteId,
    descuentos: lineas
      .filter((l) => Number(l.descuentoManualPct) > 0)
      .map((l) => [l.productoUnidadId, Number(l.descuentoManualPct).toFixed(2)])
      .sort((a, b) => ((a[0] as string) < (b[0] as string) ? -1 : 1)),
  };
}

/** POST /ventas/preventas/:id/anulacion */
export const AnulacionPreventa = z.object({
  motivo: z.string().trim().min(5, 'Explique el motivo (mínimo 5 caracteres)').max(250, 'Máximo 250 caracteres'),
});
export type AnulacionPreventa = z.infer<typeof AnulacionPreventa>;

// — Consultas —

export const FiltroPreventas = z.object({
  estado: z.union([z.literal('ABIERTAS'), z.literal('TODAS'), EstadoPreventa]).default('ABIERTAS'),
  /** Ticket, cliente (nombre o identificación) o vendedor. */
  q: z.string().trim().max(80).optional(),
  pagina: z.coerce.number().int().min(1).default(1),
});
export type FiltroPreventas = z.input<typeof FiltroPreventas>;
export type FiltroPreventasValidado = z.output<typeof FiltroPreventas>;

const Ref = z.object({ id: z.uuid(), nombre: z.string() });

export const PreventaResumen = z.object({
  id: z.uuid(),
  codigoTicket: z.string(),
  estado: EstadoPreventa,
  cliente: z.object({ id: z.uuid(), razonSocial: z.string(), identificacion: z.string() }).nullable(),
  vendedor: Ref,
  sucursal: Ref,
  cotizacion: z.object({ id: z.uuid(), numero: z.string() }).nullable(),
  lineas: z.number().int(),
  total: z.string(),
  creadoEn: z.iso.datetime(),
  expiraEn: z.iso.datetime(),
});
export type PreventaResumen = z.infer<typeof PreventaResumen>;

export const ListaPreventas = z.object({
  elementos: z.array(PreventaResumen),
  total: z.number().int(),
  pagina: z.number().int(),
  porPagina: z.number().int(),
});
export type ListaPreventas = z.infer<typeof ListaPreventas>;

export const LineaPreventa = z.object({
  id: z.uuid(),
  orden: z.number().int(),
  productoId: z.uuid(),
  productoUnidadId: z.uuid(),
  sku: z.string(),
  nombre: z.string(),
  unidad: z.string(),
  factor: z.string(),
  bodega: Ref,
  cantidad: z.string(),
  cantidadBase: z.string(),
  precioLista: z.string(),
  descuentoVolumenPct: z.string(),
  descuentoManualPct: z.string(),
  precioUnitario: z.string(),
  precioUnitarioConIva: z.string(),
  ivaPct: z.string(),
  subtotal: z.string(),
  iva: z.string(),
  total: z.string(),
  /** Disponible ahora en la bodega (unidad base): alerta temprana, el cobro vuelve a validar. */
  disponibleBase: z.string(),
});
export type LineaPreventa = z.infer<typeof LineaPreventa>;

export const PermisosPreventa = z.object({ anular: z.boolean(), cobrar: z.boolean() });
export type PermisosPreventa = z.infer<typeof PermisosPreventa>;

export const PreventaDetalle = PreventaResumen.extend({
  lineasDetalle: z.array(LineaPreventa),
  subtotal: z.string(),
  impuestos: z.string(),
  observaciones: z.string().nullable(),
  /** Un supervisor autorizó descuentos por encima del libre. */
  descuentoAutorizado: z.boolean(),
  cobradaEn: z.iso.datetime().nullable(),
  anulacion: z.object({ en: z.iso.datetime(), por: z.string(), motivo: z.string() }).nullable(),
  permisos: PermisosPreventa,
});
export type PreventaDetalle = z.infer<typeof PreventaDetalle>;

/** GET /ventas/preventas/opciones */
export const OpcionesPreventa = z.object({
  sucursales: z.array(z.object({ id: z.uuid(), nombre: z.string(), bodegas: z.array(z.object({ id: z.uuid(), nombre: z.string(), predeterminada: z.boolean() })) })),
  /** Sede de la terminal de la sesión (o la única del usuario). */
  sucursalPredeterminada: z.uuid().nullable(),
  vigenciaHoras: z.number().int(),
  descuentoLibrePct: z.string(),
});
export type OpcionesPreventa = z.infer<typeof OpcionesPreventa>;