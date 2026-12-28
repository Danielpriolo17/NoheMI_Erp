/**
 * Contratos de cotizaciones (RF-13): borrador, emisión con vigencia y reserva temporal opcional,
 * envío digital, anulación, conversión total o parcial a preventa y reporte de conversión por
 * vendedor. Los valores en pesos viajan como texto decimal con punto.
 */
import { z } from 'zod';
import { EstadoCreditoCodigo } from './clientes';
import { TipoIdentificacion } from './compras';
import { MAX_LINEAS_LIQUIDACION } from './precios';

const opcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres`)
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .default(null);
const Dinero = z
  .string()
  .trim()
  .regex(/^\d{1,13}(\.\d{1,2})?$/, 'Valor en pesos con hasta 2 decimales (use punto)');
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
const Fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use el formato AAAA-MM-DD');

/** Estado que ve el usuario: una cotización emitida cuya vigencia pasó se muestra VENCIDA. */
export const EstadoCotizacion = z.enum(['BORRADOR', 'EMITIDA', 'CONVERTIDA_PARCIAL', 'CONVERTIDA', 'VENCIDA', 'ANULADA']);
export type EstadoCotizacion = z.infer<typeof EstadoCotizacion>;

// — Borrador —

export const LineaCotizacionEntrada = z.object({
  productoUnidadId: z.uuid(),
  cantidad: Cantidad,
  descuentoManualPct: Porcentaje.default('0'),
  /** Sin bodega: la de mostrador de la sede. */
  bodegaId: z.uuid().nullable().default(null),
});
export type LineaCotizacionEntrada = z.input<typeof LineaCotizacionEntrada>;

/** POST /ventas/cotizaciones y PUT /ventas/cotizaciones/:id (solo en borrador). */
export const DatosCotizacion = z
  .object({
    clienteId: z.uuid({ error: 'Seleccione el cliente' }),
    /** Obra o dirección de entrega del cliente. */
    direccionId: z.uuid().nullable().default(null),
    sucursalId: z.uuid({ error: 'Seleccione la sede' }),
    vigenciaDias: z.coerce.number({ error: 'Escriba los días de vigencia' }).int('Solo días enteros').min(1, 'Mínimo 1 día').max(90, 'Máximo 90 días'),
    /** Transporte de carga: excluido de IVA. */
    valorFlete: Dinero.default('0'),
    /** Condiciones de entrega y flete que verá el cliente. */
    condiciones: opcional(1000),
    observaciones: opcional(500),
    lineas: z.array(LineaCotizacionEntrada).min(1, 'Agregue al menos un producto').max(MAX_LINEAS_LIQUIDACION, `Máximo ${MAX_LINEAS_LIQUIDACION} productos`),
  })
  .superRefine((d, ctx) => {
    const vistos = new Set<string>();
    d.lineas.forEach((l, i) => {
      if (vistos.has(l.productoUnidadId)) ctx.addIssue({ code: 'custom', path: ['lineas', i, 'productoUnidadId'], message: 'La presentación está repetida: sume la cantidad en una sola línea' });
      vistos.add(l.productoUnidadId);
    });
  });
export type DatosCotizacion = z.input<typeof DatosCotizacion>;
export type DatosCotizacionValidados = z.output<typeof DatosCotizacion>;

// — Emisión, envío y anulación —

export const CotizacionCreada = z.object({ id: z.uuid(), numero: z.string() });
export type CotizacionCreada = z.infer<typeof CotizacionCreada>;

/** POST /ventas/cotizaciones/:id/emision */
export const EmisionCotizacion = z.object({
  /** Horas de reserva temporal del inventario (0 = sin reserva). */
  reservaHoras: z.coerce.number().int('Solo horas enteras').min(0, 'No puede ser negativo').max(720, 'Máximo 720 horas').default(0),
  /** Autorización de supervisor para descuentos por encima del libre. */
  aprobacionId: z.uuid().nullable().default(null),
});
export type EmisionCotizacion = z.input<typeof EmisionCotizacion>;
export type EmisionCotizacionValidada = z.output<typeof EmisionCotizacion>;
export const CotizacionEmitida = z.object({ vigenteHasta: z.string(), reservaHasta: z.iso.datetime().nullable() });
export type CotizacionEmitida = z.infer<typeof CotizacionEmitida>;

/**
 * Contexto que firma el supervisor al autorizar los descuentos de una cotización. La web y la
 * API lo construyen igual: si cambia un descuento, la autorización deja de servir.
 */
export function contextoDescuentosCotizacion(cotizacionId: string, lineas: readonly { productoUnidadId: string; descuentoManualPct: string }[]) {
  return {
    cotizacionId,
    descuentos: lineas
      .filter((l) => Number(l.descuentoManualPct) > 0)
      .map((l) => [l.productoUnidadId, Number(l.descuentoManualPct).toFixed(2)])
      .sort((a, b) => ((a[0] as string) < (b[0] as string) ? -1 : 1)),
  };
}

export const CanalEnvio = z.enum(['WHATSAPP', 'CORREO', 'IMPRESA']);
export type CanalEnvio = z.infer<typeof CanalEnvio>;

/** POST /ventas/cotizaciones/:id/envios — registra cómo se entregó al cliente. */
export const EnvioCotizacion = z.object({ canal: CanalEnvio, destino: opcional(150) });
export type EnvioCotizacion = z.input<typeof EnvioCotizacion>;
export type EnvioCotizacionValidado = z.output<typeof EnvioCotizacion>;

/** POST /ventas/cotizaciones/:id/anulacion */
export const AnulacionCotizacion = z.object({
  motivo: z.string().trim().min(10, 'Explique el motivo (mínimo 10 caracteres)').max(250, 'Máximo 250 caracteres'),
});
export type AnulacionCotizacion = z.infer<typeof AnulacionCotizacion>;

// — Conversión a preventa —

/** POST /ventas/cotizaciones/:id/conversion — total o parcial, en un solo paso. */
export const ConversionCotizacion = z.object({
  lineas: z
    .array(z.object({ lineaId: z.uuid(), cantidad: Cantidad }))
    .min(1, 'Elija al menos un producto para convertir')
    .max(MAX_LINEAS_LIQUIDACION),
  /** Obligatorio si la cotización venció: se liquida con los precios vigentes. */
  recalcular: z.boolean().default(false),
});
export type ConversionCotizacion = z.input<typeof ConversionCotizacion>;
export type ConversionCotizacionValidada = z.output<typeof ConversionCotizacion>;

export const LineaConversion = z.object({
  lineaId: z.uuid(),
  sku: z.string(),
  nombre: z.string(),
  unidad: z.string(),
  factor: z.string(),
  /** Pendiente por convertir en la presentación cotizada. */
  pendiente: z.string(),
  pendienteBase: z.string(),
  bodega: z.object({ id: z.uuid(), nombre: z.string() }),
  /** Disponible en esa bodega más lo que esta cotización tiene reservado. */
  disponibleBase: z.string(),
  precioCotizadoConIva: z.string(),
  /** Solo si la cotización venció: el precio con IVA de hoy, o el motivo por el que no se puede vender. */
  precioVigenteConIva: z.string().nullable(),
  errorVigente: z.string().nullable(),
});
export type LineaConversion = z.infer<typeof LineaConversion>;

export const VistaConversion = z.object({
  vencida: z.boolean(),
  vigenteHasta: z.string(),
  horasPreventa: z.number(),
  lineas: z.array(LineaConversion),
});
export type VistaConversion = z.infer<typeof VistaConversion>;

export const PreventaCreada = z.object({
  id: z.uuid(),
  codigoTicket: z.string(),
  expiraEn: z.iso.datetime(),
  total: z.string(),
  recalculada: z.boolean(),
});
export type PreventaCreada = z.infer<typeof PreventaCreada>;

// — Consultas —

export const FiltroCotizaciones = z.object({
  q: z.string().trim().max(100).optional(),
  /** ABIERTAS = emitidas vigentes o convertidas en parte. */
  estado: z.union([EstadoCotizacion, z.enum(['TODAS', 'ABIERTAS'])]).default('TODAS'),
  vendedorId: z.uuid().optional(),
  desde: Fecha.optional(),
  hasta: Fecha.optional(),
  pagina: z.coerce.number().int().min(1).default(1),
});
export type FiltroCotizaciones = z.input<typeof FiltroCotizaciones>;
export type FiltroCotizacionesValidado = z.output<typeof FiltroCotizaciones>;

export const CotizacionResumen = z.object({
  id: z.uuid(),
  numero: z.string(),
  estado: EstadoCotizacion,
  cliente: z.object({ id: z.uuid(), razonSocial: z.string(), identificacion: z.string() }),
  obra: z.string().nullable(),
  vendedor: z.object({ id: z.uuid(), nombre: z.string() }),
  sucursal: z.string(),
  creadoEn: z.iso.datetime(),
  emitidaEn: z.iso.datetime().nullable(),
  vigenteHasta: z.string(),
  total: z.string(),
  /** Inventario reservado y la reserva aún vigente. */
  reservada: z.boolean(),
  /** Porcentaje del valor ya convertido en preventa. */
  convertidoPct: z.number(),
});
export type CotizacionResumen = z.infer<typeof CotizacionResumen>;

export const ListaCotizaciones = z.object({
  elementos: z.array(CotizacionResumen),
  total: z.number(),
  pagina: z.number(),
  porPagina: z.number(),
});
export type ListaCotizaciones = z.infer<typeof ListaCotizaciones>;

export const LineaCotizacion = z.object({
  id: z.uuid(),
  orden: z.number(),
  productoId: z.uuid(),
  productoUnidadId: z.uuid(),
  sku: z.string(),
  nombre: z.string(),
  unidad: z.string(),
  factor: z.string(),
  cantidad: z.string(),
  cantidadBase: z.string(),
  unidadBase: z.string(),
  bodega: z.object({ id: z.uuid(), nombre: z.string() }).nullable(),
  precioLista: z.string(),
  descuentoVolumenPct: z.string(),
  descuentoManualPct: z.string(),
  precioUnitario: z.string(),
  precioUnitarioConIva: z.string(),
  ivaPct: z.string(),
  subtotal: z.string(),
  iva: z.string(),
  total: z.string(),
  cantidadConvertidaBase: z.string(),
  cantidadReservadaBase: z.string(),
  pendienteBase: z.string(),
});
export type LineaCotizacion = z.infer<typeof LineaCotizacion>;

export const PreventaDeCotizacion = z.object({
  id: z.uuid(),
  codigoTicket: z.string(),
  estado: z.enum(['ABIERTA', 'COBRADA', 'ANULADA', 'VENCIDA']),
  creadoEn: z.iso.datetime(),
  expiraEn: z.iso.datetime(),
  total: z.string(),
  vendedor: z.string(),
  /** Factura con la que se cobró (trazabilidad cotización → factura). */
  factura: z.string().nullable(),
});
export type PreventaDeCotizacion = z.infer<typeof PreventaDeCotizacion>;

export const PermisosCotizacion = z.object({
  editar: z.boolean(),
  emitir: z.boolean(),
  convertir: z.boolean(),
  anular: z.boolean(),
  duplicar: z.boolean(),
  enviar: z.boolean(),
});
export type PermisosCotizacion = z.infer<typeof PermisosCotizacion>;

export const CotizacionDetalle = z.object({
  id: z.uuid(),
  numero: z.string(),
  estado: EstadoCotizacion,
  cliente: z.object({
    id: z.uuid(),
    razonSocial: z.string(),
    tipoIdentificacion: TipoIdentificacion,
    identificacion: z.string(),
    email: z.string().nullable(),
    telefono: z.string().nullable(),
    direccion: z.string().nullable(),
    ciudad: z.string().nullable(),
    plazoDias: z.number(),
    estadoCredito: EstadoCreditoCodigo,
  }),
  obra: z
    .object({ id: z.uuid(), nombreObra: z.string(), direccion: z.string(), ciudad: z.string().nullable(), contacto: z.string().nullable(), telefono: z.string().nullable() })
    .nullable(),
  vendedor: z.object({ id: z.uuid(), nombre: z.string() }),
  sucursal: z.object({ id: z.uuid(), nombre: z.string(), direccion: z.string().nullable(), ciudad: z.string().nullable() }),
  lista: z.object({ id: z.uuid(), nombre: z.string() }),
  vigenciaDias: z.number(),
  vigenteHasta: z.string(),
  creadoEn: z.iso.datetime(),
  emitidaEn: z.iso.datetime().nullable(),
  reservaHasta: z.iso.datetime().nullable(),
  /** La reserva sigue vigente y hay unidades reservadas. */
  reservaVigente: z.boolean(),
  condiciones: z.string().nullable(),
  observaciones: z.string().nullable(),
  valorFlete: z.string(),
  subtotal: z.string(),
  impuestos: z.string(),
  total: z.string(),
  lineas: z.array(LineaCotizacion),
  aprobacion: z.object({ aprobador: z.string(), en: z.iso.datetime() }).nullable(),
  enviadaEn: z.iso.datetime().nullable(),
  anulacion: z.object({ motivo: z.string(), en: z.iso.datetime(), por: z.string() }).nullable(),
  preventas: z.array(PreventaDeCotizacion),
  /** Descuento manual máximo sin supervisor. */
  descuentoLibrePct: z.string(),
  /** En borrador: algún descuento supera el libre y la emisión pedirá supervisor. */
  requiereAutorizacion: z.boolean(),
  permisos: PermisosCotizacion,
});
export type CotizacionDetalle = z.infer<typeof CotizacionDetalle>;

export const OpcionesCotizacion = z.object({
  sucursales: z.array(z.object({ id: z.uuid(), nombre: z.string(), bodegas: z.array(z.object({ id: z.uuid(), nombre: z.string(), predeterminada: z.boolean() })) })),
  vigenciaDias: z.number(),
  /** 0: las reservas temporales están desactivadas. */
  reservaHorasMax: z.number(),
  descuentoLibrePct: z.string(),
  /** Para filtrar la bandeja (solo con alcance global). */
  vendedores: z.array(z.object({ id: z.uuid(), nombre: z.string() })),
});
export type OpcionesCotizacion = z.infer<typeof OpcionesCotizacion>;

/** GET /ventas/cotizaciones/conversion?desde&hasta — tasa de conversión por vendedor. */
export const FiltroReporteConversion = z
  .object({
    desde: Fecha,
    hasta: Fecha,
    /** Por defecto solo vendedores activos (quien ya no trabaja aquí queda fuera). */
    inactivos: z
      .enum(['true', 'false'])
      .default('false')
      .transform((v) => v === 'true'),
  })
  .refine((d) => d.desde <= d.hasta, { path: ['hasta'], message: 'La fecha final es anterior a la inicial' });
export type FiltroReporteConversion = z.input<typeof FiltroReporteConversion>;
export type FiltroReporteConversionValidado = z.output<typeof FiltroReporteConversion>;

export const FilaConversion = z.object({
  vendedor: z.object({ id: z.uuid(), nombre: z.string() }),
  emitidas: z.number(),
  convertidas: z.number(),
  parciales: z.number(),
  vencidas: z.number(),
  anuladas: z.number(),
  valorCotizado: z.string(),
  valorConvertido: z.string(),
  /** Cotizaciones con alguna conversión ÷ emitidas (sin anuladas). */
  tasaPct: z.string(),
  /** Valor convertido ÷ valor cotizado. */
  tasaValorPct: z.string(),
});
export type FilaConversion = z.infer<typeof FilaConversion>;

export const ReporteConversion = z.object({
  desde: z.string(),
  hasta: z.string(),
  filas: z.array(FilaConversion),
  totales: FilaConversion.omit({ vendedor: true }),
});
export type ReporteConversion = z.infer<typeof ReporteConversion>;