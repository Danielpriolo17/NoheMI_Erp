/**
 * Contratos del POS (RF-14 y RF-18): cobro de un ticket de preventa o de una venta directa con
 * pagos mixtos, factura (POS electrónica o factura electrónica), tirilla, órdenes de alistamiento
 * y la confirmación de tesorería de transferencias y cheques.
 */
import { z } from 'zod';
import { EstadoCredito } from './clientes';
import { MAX_LINEAS_LIQUIDACION } from './precios';
import { LineaPreventaEntrada } from './preventas';

const Dinero = z
  .string()
  .trim()
  .regex(/^\d{1,13}(\.\d{1,2})?$/, 'Valor en pesos con hasta 2 decimales (use punto)');
const Positivo = Dinero.refine((v) => Number(v) > 0, 'Debe ser mayor que cero');
const Cantidad = z
  .string()
  .trim()
  .regex(/^\d{1,10}(\.\d{1,4})?$/, 'Cantidad con hasta 4 decimales (use punto)');
const Banco = z.string().trim().min(2, 'Indique el banco').max(60).transform((v) => v.toUpperCase());
/** Referencia bancaria o número de cheque: sin espacios ni guiones, en mayúsculas. */
const Referencia = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s-]/g, '').toUpperCase())
  .pipe(z.string().regex(/^[A-Z0-9]{4,40}$/, 'Referencia de 4 a 40 letras o números'));
const TextoOpcional = z
  .string()
  .trim()
  .max(250, 'Máximo 250 caracteres')
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .default(null);

export const MedioPago = z.enum(['EFECTIVO', 'TARJETA_DEBITO', 'TARJETA_CREDITO', 'TRANSFERENCIA', 'CHEQUE', 'CREDITO_INTERNO', 'SALDO_FAVOR']);
export type MedioPago = z.infer<typeof MedioPago>;

export const MEDIOS_PAGO: Readonly<Record<MedioPago, { titulo: string; requiereConfirmacion: boolean }>> = {
  EFECTIVO: { titulo: 'Efectivo', requiereConfirmacion: false },
  TARJETA_DEBITO: { titulo: 'Tarjeta débito', requiereConfirmacion: false },
  TARJETA_CREDITO: { titulo: 'Tarjeta crédito', requiereConfirmacion: false },
  TRANSFERENCIA: { titulo: 'Transferencia', requiereConfirmacion: true },
  CHEQUE: { titulo: 'Cheque', requiereConfirmacion: true },
  CREDITO_INTERNO: { titulo: 'Crédito', requiereConfirmacion: false },
  SALDO_FAVOR: { titulo: 'Saldo a favor', requiereConfirmacion: false },
};

export const PagoEntrada = z.discriminatedUnion('medio', [
  z.object({ medio: z.literal('EFECTIVO'), valor: Positivo, recibido: Dinero }),
  z.object({ medio: z.literal('TARJETA_DEBITO'), valor: Positivo, numeroAprobacion: z.string().trim().regex(/^[A-Za-z0-9]{4,12}$/, 'Número de aprobación del voucher (4 a 12 caracteres)') }),
  z.object({ medio: z.literal('TARJETA_CREDITO'), valor: Positivo, numeroAprobacion: z.string().trim().regex(/^[A-Za-z0-9]{4,12}$/, 'Número de aprobación del voucher (4 a 12 caracteres)') }),
  z.object({ medio: z.literal('TRANSFERENCIA'), valor: Positivo, banco: Banco, referencia: Referencia }),
  z.object({ medio: z.literal('CHEQUE'), valor: Positivo, banco: Banco, referencia: Referencia }),
  z.object({ medio: z.literal('CREDITO_INTERNO'), valor: Positivo }),
  z.object({ medio: z.literal('SALDO_FAVOR'), valor: Positivo, saldoFavorId: z.uuid() }),
]);
export type PagoEntrada = z.input<typeof PagoEntrada>;
export type PagoValidado = z.output<typeof PagoEntrada>;

export const TipoDocumentoVenta = z.enum(['POS', 'ELECTRONICA']);
export type TipoDocumentoVenta = z.infer<typeof TipoDocumentoVenta>;
export const ModalidadEntrega = z.enum(['INMEDIATA', 'DOMICILIO', 'PARCIAL']);
export type ModalidadEntrega = z.infer<typeof ModalidadEntrega>;

/** Lo que el cliente se lleva ya cuando la entrega es parcial; el resto queda en custodia (RF-15). */
export const EntregaAhora = z.object({ productoUnidadId: z.uuid(), cantidad: Cantidad });
export type EntregaAhora = z.input<typeof EntregaAhora>;

const Venta = z.object({
  /** Ticket escaneado; sin él, venta directa con `lineas`. */
  preventaId: z.uuid().nullable().default(null),
  /** Sin cliente: consumidor final. Con preventa a nombre de un cliente, se respeta ese cliente. */
  clienteId: z.uuid().nullable().default(null),
  lineas: z.array(LineaPreventaEntrada).max(MAX_LINEAS_LIQUIDACION, `Máximo ${MAX_LINEAS_LIQUIDACION} productos`).default([]),
});
const reglasVenta = (d: { preventaId: string | null; lineas: readonly { productoUnidadId: string }[] }, ctx: z.RefinementCtx) => {
  if (d.preventaId && d.lineas.length > 0) ctx.addIssue({ code: 'custom', path: ['lineas'], message: 'Con un ticket de preventa no se agregan productos: cobre el ticket como está' });
  if (!d.preventaId && d.lineas.length === 0) ctx.addIssue({ code: 'custom', path: ['lineas'], message: 'Escanee un ticket o agregue productos' });
  const vistos = new Set<string>();
  d.lineas.forEach((l, i) => {
    if (vistos.has(l.productoUnidadId)) ctx.addIssue({ code: 'custom', path: ['lineas', i, 'productoUnidadId'], message: 'La presentación está repetida: sume la cantidad en una sola línea' });
    vistos.add(l.productoUnidadId);
  });
};

/** POST /caja/cobros/previsualizacion — totales, existencias y crédito antes de recibir el pago (CB-04). */
export const SolicitudPrevisualizacion = Venta.superRefine(reglasVenta);
export type SolicitudPrevisualizacion = z.input<typeof SolicitudPrevisualizacion>;
export type SolicitudPrevisualizacionValidada = z.output<typeof SolicitudPrevisualizacion>;

/** POST /caja/cobros */
export const DatosCobro = Venta.extend({
  /** Lo genera la caja por venta: reintentar la misma operación no factura dos veces (CB-01). */
  operacionId: z.uuid(),
  tipoDocumento: TipoDocumentoVenta,
  modalidad: ModalidadEntrega.default('INMEDIATA'),
  direccionId: z.uuid().nullable().default(null),
  entregasAhora: z.array(EntregaAhora).max(MAX_LINEAS_LIQUIDACION).default([]),
  observaciones: TextoOpcional,
  pagos: z.array(PagoEntrada).min(1, 'Registre al menos un pago').max(8, 'Máximo 8 pagos'),
  /** «venta:descuento_extra» para descuentos fuera del libre en venta directa. */
  aprobacionDescuentoId: z.uuid().nullable().default(null),
  /** «cliente:liberar_cupo» cuando el crédito está bloqueado o no alcanza el cupo. */
  aprobacionCreditoId: z.uuid().nullable().default(null),
}).superRefine((d, ctx) => {
  reglasVenta(d, ctx);
  if (d.pagos.filter((p) => p.medio === 'EFECTIVO').length > 1) ctx.addIssue({ code: 'custom', path: ['pagos'], message: 'Registre el efectivo en un solo pago' });
  if (d.pagos.filter((p) => p.medio === 'CREDITO_INTERNO').length > 1) ctx.addIssue({ code: 'custom', path: ['pagos'], message: 'Registre el crédito en un solo pago' });
  d.pagos.forEach((p, i) => {
    if (p.medio === 'EFECTIVO' && Number(p.recibido) < Number(p.valor)) ctx.addIssue({ code: 'custom', path: ['pagos', i, 'recibido'], message: 'Lo recibido no cubre el valor del pago' });
  });
  const refs = d.pagos.flatMap((p) => (p.medio === 'TRANSFERENCIA' || p.medio === 'CHEQUE' ? [`${p.banco}|${p.referencia}`] : []));
  if (new Set(refs).size !== refs.length) ctx.addIssue({ code: 'custom', path: ['pagos'], message: 'Una referencia bancaria está repetida' });
  if (d.modalidad === 'DOMICILIO' && !d.direccionId) ctx.addIssue({ code: 'custom', path: ['direccionId'], message: 'Elija la dirección de entrega' });
  if (d.modalidad !== 'PARCIAL' && d.entregasAhora.length > 0) ctx.addIssue({ code: 'custom', path: ['entregasAhora'], message: 'Solo la entrega parcial indica qué se lleva ahora' });
});
export type DatosCobro = z.input<typeof DatosCobro>;
export type DatosCobroValidados = z.output<typeof DatosCobro>;

/** Lo que aprueba quien libera el cupo: este cliente y este valor a crédito. */
export const contextoLiberarCupo = (clienteId: string, monto: string) => ({ clienteId, monto: Number(monto).toFixed(2) });

const Ref = z.object({ id: z.uuid(), nombre: z.string() });

export const LineaVenta = z.object({
  productoId: z.uuid(),
  productoUnidadId: z.uuid(),
  sku: z.string(),
  nombre: z.string(),
  unidad: z.string(),
  factor: z.string(),
  /** Se vende por peso (KG, G o LB): la báscula puede dictar la cantidad. */
  pesable: z.boolean(),
  esKit: z.boolean(),
  bodega: Ref,
  cantidad: z.string(),
  cantidadBase: z.string(),
  descuentoVolumenPct: z.string(),
  descuentoManualPct: z.string(),
  precioUnitarioConIva: z.string(),
  ivaPct: z.string(),
  subtotal: z.string(),
  iva: z.string(),
  total: z.string(),
  disponibleBase: z.string(),
});
export type LineaVenta = z.infer<typeof LineaVenta>;

export const ClienteVenta = z.object({
  id: z.uuid().nullable(),
  razonSocial: z.string(),
  identificacion: z.string(),
  consumidorFinal: z.boolean(),
  direcciones: z.array(z.object({ id: z.uuid(), nombre: z.string(), direccion: z.string() })),
});
export type ClienteVenta = z.infer<typeof ClienteVenta>;

export const SaldoFavorDisponible = z.object({ id: z.uuid(), saldo: z.string(), origen: z.string(), creadoEn: z.iso.datetime() });
export type SaldoFavorDisponible = z.infer<typeof SaldoFavorDisponible>;

export const Previsualizacion = z.object({
  preventa: z.object({ id: z.uuid(), codigoTicket: z.string(), vendedor: z.string(), observaciones: z.string().nullable() }).nullable(),
  cliente: ClienteVenta,
  lista: z.string(),
  lineas: z.array(LineaVenta),
  subtotal: z.string(),
  impuestos: z.string(),
  total: z.string(),
  /** Venta directa con descuentos fuera del libre: un supervisor los autoriza al cobrar. */
  requiereAutorizacionDescuento: z.boolean(),
  /** Líneas que no tienen disponible suficiente ahora (otro cajero pudo vender primero). */
  faltantes: z.array(z.object({ sku: z.string(), disponible: z.string(), solicitado: z.string() })),
  credito: EstadoCredito.nullable(),
  saldosFavor: z.array(SaldoFavorDisponible),
  documentoSugerido: TipoDocumentoVenta,
});
export type Previsualizacion = z.infer<typeof Previsualizacion>;

export const FacturaEmitida = z.object({
  id: z.uuid(),
  documento: z.string(),
  tipo: TipoDocumentoVenta,
  total: z.string(),
  cambio: z.string(),
  credito: z.string(),
  alistamientos: z.array(z.object({ numero: z.string(), bodega: z.string() })),
  /** Transferencias y cheques que tesorería debe confirmar. */
  pendientesConfirmacion: z.number().int(),
  /** La misma operación ya se había facturado: se devuelve esa factura. */
  repetida: z.boolean(),
});
export type FacturaEmitida = z.infer<typeof FacturaEmitida>;

export const EstadoConfirmacionPago = z.enum(['NO_REQUIERE', 'PENDIENTE', 'CONFIRMADO', 'RECHAZADO']);
export type EstadoConfirmacionPago = z.infer<typeof EstadoConfirmacionPago>;

export const PagoFactura = z.object({
  medio: MedioPago,
  valor: z.string(),
  recibido: z.string().nullable(),
  cambio: z.string(),
  banco: z.string().nullable(),
  referencia: z.string().nullable(),
  numeroAprobacion: z.string().nullable(),
  estadoConfirmacion: EstadoConfirmacionPago,
});
export type PagoFactura = z.infer<typeof PagoFactura>;

/** GET /caja/facturas/:id — lo que lleva la tirilla. */
export const FacturaDetalle = z.object({
  id: z.uuid(),
  documento: z.string(),
  tipo: z.enum(['ELECTRONICA', 'POS', 'CONTINGENCIA']),
  estado: z.enum(['EMITIDA', 'ANULADA']),
  estadoFiscal: z.string(),
  fechaEmision: z.iso.datetime(),
  cliente: z.object({ id: z.uuid(), razonSocial: z.string(), identificacion: z.string(), consumidorFinal: z.boolean() }),
  direccion: z.string().nullable(),
  cajero: z.string(),
  vendedor: z.string().nullable(),
  terminal: z.string(),
  sucursal: z.string(),
  modalidad: ModalidadEntrega,
  preventa: z.string().nullable(),
  observaciones: z.string().nullable(),
  lineas: z.array(
    z.object({
      linea: z.number().int(),
      sku: z.string(),
      nombre: z.string(),
      unidad: z.string(),
      cantidad: z.string(),
      precioUnitarioConIva: z.string(),
      descuentoPct: z.string(),
      ivaPct: z.string(),
      total: z.string(),
      /** Componente de un kit: se entrega, pero no suma al total. */
      esComponente: z.boolean(),
    }),
  ),
  subtotal: z.string(),
  impuestos: z.string(),
  total: z.string(),
  ivaPorTarifa: z.array(z.object({ tarifa: z.string(), base: z.string(), iva: z.string() })),
  pagos: z.array(PagoFactura),
  cambio: z.string(),
  credito: z.object({ valor: z.string(), vence: z.string() }).nullable(),
  alistamientos: z.array(z.object({ numero: z.string(), bodega: z.string(), estado: z.string() })),
  resolucion: z.object({ numero: z.string(), desde: z.string(), hasta: z.string(), vigenteDesde: z.string(), vigenteHasta: z.string() }).nullable(),
});
export type FacturaDetalle = z.infer<typeof FacturaDetalle>;

/** GET /caja/facturas — ventas del turno vigente de la sesión. */
export const VentasTurno = z.object({
  turnoId: z.uuid().nullable(),
  facturas: z.array(z.object({ id: z.uuid(), documento: z.string(), cliente: z.string(), total: z.string(), fechaEmision: z.iso.datetime(), medios: z.array(MedioPago) })),
  porMedio: z.array(z.object({ medio: MedioPago, valor: z.string() })),
  total: z.string(),
});
export type VentasTurno = z.infer<typeof VentasTurno>;

/** POST /caja/carrito/eventos — CB-07: lo que se retira del carrito antes de cobrar queda registrado. */
export const EventoCarritoEntrada = z.object({
  carritoRef: z.string().trim().min(4).max(40),
  productoId: z.uuid(),
  cantidad: Cantidad.refine((v) => Number(v) > 0, 'Debe ser mayor que cero'),
  valor: Dinero,
});
export type EventoCarritoEntrada = z.infer<typeof EventoCarritoEntrada>;

// — Tesorería —

export const FiltroConfirmaciones = z.object({ estado: z.enum(['PENDIENTE', 'TODAS']).default('PENDIENTE') });
export type FiltroConfirmaciones = z.input<typeof FiltroConfirmaciones>;

export const PagoPorConfirmar = z.object({
  id: z.uuid(),
  medio: z.enum(['TRANSFERENCIA', 'CHEQUE']),
  banco: z.string(),
  referencia: z.string(),
  valor: z.string(),
  factura: z.object({ id: z.uuid(), documento: z.string() }),
  cliente: z.string(),
  cajero: z.string(),
  terminal: z.string(),
  recibidoEn: z.iso.datetime(),
  estado: EstadoConfirmacionPago,
  confirmadoPor: z.string().nullable(),
  confirmadoEn: z.iso.datetime().nullable(),
  motivoRechazo: z.string().nullable(),
});
export type PagoPorConfirmar = z.infer<typeof PagoPorConfirmar>;

export const DecisionConfirmacion = z
  .object({ decision: z.enum(['CONFIRMAR', 'RECHAZAR']), motivo: TextoOpcional })
  .refine((d) => d.decision === 'CONFIRMAR' || (d.motivo?.length ?? 0) >= 5, { path: ['motivo'], message: 'Explique por qué se rechaza (mínimo 5 caracteres)' });
export type DecisionConfirmacion = z.input<typeof DecisionConfirmacion>;
export type DecisionConfirmacionValidada = z.output<typeof DecisionConfirmacion>;