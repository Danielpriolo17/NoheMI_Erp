/**
 * Contratos de compras (RF-08): proveedores y órdenes de compra.
 * Cantidades, costos y valores viajan como texto decimal con punto (sin pérdida de precisión).
 */
import { z } from 'zod';
import { CantidadNoNegativa, CantidadPositiva, CostoUnitario, NumeroSerie } from './inventario';

const Fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use el formato AAAA-MM-DD');
const opcional = (max: number, mensaje = `Máximo ${max} caracteres`) =>
  z
    .string()
    .trim()
    .max(max, mensaje)
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .default(null);
const Porcentaje = z
  .string()
  .trim()
  .regex(/^\d{1,3}(\.\d{1,2})?$/, 'Porcentaje con hasta 2 decimales (use punto)')
  .refine((v) => Number(v) <= 100, 'No puede superar el 100 %');
const Dias = z.coerce.number({ error: 'Escriba un número de días' }).int('Solo días enteros').min(0, 'No puede ser negativo').max(365, 'Máximo 365 días');

// — Terceros y proveedores —

export const TipoIdentificacion = z.enum(['NIT', 'CC', 'CE', 'PASAPORTE', 'NIT_EXTRANJERO']);
export type TipoIdentificacion = z.infer<typeof TipoIdentificacion>;
export const NOMBRES_TIPO_IDENTIFICACION: Readonly<Record<TipoIdentificacion, string>> = {
  NIT: 'NIT',
  CC: 'Cédula de ciudadanía',
  CE: 'Cédula de extranjería',
  PASAPORTE: 'Pasaporte',
  NIT_EXTRANJERO: 'NIT extranjero',
};

/** Responsabilidades fiscales del RUT más comunes en proveedores (DIAN, casilla 53). */
export const RESPONSABILIDADES_FISCALES: Readonly<Record<string, string>> = {
  'O-13': 'Gran contribuyente',
  'O-15': 'Autorretenedor',
  'O-23': 'Agente de retención en el impuesto sobre las ventas',
  'O-47': 'Régimen simple de tributación',
  'R-99-PN': 'No aplica – otros',
};

export const RegimenTributario = z.enum(['RESPONSABLE_IVA', 'NO_RESPONSABLE_IVA', 'REGIMEN_SIMPLE', 'GRAN_CONTRIBUYENTE']);
export type RegimenTributario = z.infer<typeof RegimenTributario>;
export const NOMBRES_REGIMEN: Readonly<Record<RegimenTributario, string>> = {
  RESPONSABLE_IVA: 'Responsable de IVA',
  NO_RESPONSABLE_IVA: 'No responsable de IVA',
  REGIMEN_SIMPLE: 'Régimen simple',
  GRAN_CONTRIBUYENTE: 'Gran contribuyente',
};

const Contacto = z.object({
  razonSocial: z.string().trim().min(3, 'Mínimo 3 caracteres').max(200, 'Máximo 200 caracteres'),
  email: z
    .string()
    .trim()
    .transform((v) => (v === '' ? null : v.toLowerCase()))
    .nullable()
    .default(null)
    .refine((v) => v === null || z.email().safeParse(v).success, 'Correo inválido'),
  telefono: opcional(40),
  direccion: opcional(250),
  ciudad: opcional(80),
  regimen: RegimenTributario.nullable().default(null),
  responsabilidadesFiscales: z
    .array(z.enum(Object.keys(RESPONSABILIDADES_FISCALES) as [string, ...string[]]))
    .max(5)
    .default([])
    .transform((v) => [...new Set(v)]),
});

/** Razón social, contacto e información tributaria: comunes a proveedores y clientes. */
export const ContactoTercero = Contacto;

/** Condiciones comerciales pactadas: alimentan la OC (descuento) y Cuentas por Pagar (plazo, pronto pago). */
const Condiciones = z.object({
  plazoDias: Dias.default(0),
  tiempoEntregaDias: Dias.default(0),
  descuentoPactadoPct: Porcentaje.default('0'),
  prontoPagoPct: Porcentaje.default('0'),
  prontoPagoDias: Dias.default(0),
});
const condicionesCoherentes = (d: z.output<typeof Condiciones>, ctx: z.RefinementCtx) => {
  if ((Number(d.prontoPagoPct) > 0) !== (d.prontoPagoDias > 0)) {
    ctx.addIssue({ code: 'custom', path: ['prontoPagoDias'], message: 'El descuento por pronto pago necesita sus días, y viceversa' });
  }
  if (d.prontoPagoDias > d.plazoDias) {
    ctx.addIssue({ code: 'custom', path: ['prontoPagoDias'], message: 'El pronto pago no puede superar el plazo de crédito' });
  }
};

export const NuevoProveedor = Contacto.extend(Condiciones.shape)
  .extend({
    tipoIdentificacion: TipoIdentificacion,
    numeroIdentificacion: z.string().trim().min(3, 'Escriba la identificación').max(25),
    dv: z
      .string()
      .trim()
      .regex(/^\d?$/, 'Un solo dígito')
      .transform((v) => (v === '' ? null : v))
      .nullable()
      .default(null),
  })
  .superRefine(condicionesCoherentes);
export type NuevoProveedor = z.input<typeof NuevoProveedor>;
export type NuevoProveedorValidado = z.output<typeof NuevoProveedor>;

/** La identificación no se edita: el tercero es único por ella y puede ser también cliente. */
export const EdicionProveedor = Contacto.extend(Condiciones.shape)
  .extend({ estado: z.enum(['ACTIVO', 'INACTIVO']) })
  .superRefine(condicionesCoherentes);
export type EdicionProveedor = z.input<typeof EdicionProveedor>;
export type EdicionProveedorValidada = z.output<typeof EdicionProveedor>;

export const FiltroProveedores = z.object({
  q: z.string().trim().max(100).optional(),
  estado: z.enum(['ACTIVO', 'INACTIVO', 'TODOS']).default('ACTIVO'),
});

export const ProveedorResumen = z.object({
  id: z.uuid(),
  tipoIdentificacion: TipoIdentificacion,
  numeroIdentificacion: z.string(),
  dv: z.string().nullable(),
  /** NIT con puntos y DV: 900.373.115-3 */
  identificacion: z.string(),
  razonSocial: z.string(),
  ciudad: z.string().nullable(),
  telefono: z.string().nullable(),
  email: z.string().nullable(),
  plazoDias: z.number(),
  tiempoEntregaDias: z.number(),
  descuentoPactadoPct: z.string(),
  estado: z.enum(['ACTIVO', 'INACTIVO']),
  ordenesAbiertas: z.number(),
});
export type ProveedorResumen = z.infer<typeof ProveedorResumen>;

export const ListaProveedores = z.object({ elementos: z.array(ProveedorResumen), hayMas: z.boolean() });
export type ListaProveedores = z.infer<typeof ListaProveedores>;

export const ProductoProveedor = z.object({
  producto: z.object({ id: z.uuid(), sku: z.string(), nombre: z.string(), unidadBase: z.string() }),
  referenciaProveedor: z.string().nullable(),
  /** Por unidad base. Se omite sin la capacidad campo:ver_costos. */
  ultimoCosto: z.string().optional(),
  tiempoEntregaDias: z.number(),
});
export type ProductoProveedor = z.infer<typeof ProductoProveedor>;

export const ProveedorDetalle = ProveedorResumen.extend({
  direccion: z.string().nullable(),
  regimen: RegimenTributario.nullable(),
  responsabilidadesFiscales: z.array(z.string()),
  prontoPagoPct: z.string(),
  prontoPagoDias: z.number(),
  creadoPor: z.string(),
  creadoEn: z.iso.datetime(),
  productos: z.array(ProductoProveedor),
});
export type ProveedorDetalle = z.infer<typeof ProveedorDetalle>;

export const IdProveedorCreado = z.object({ id: z.uuid(), identificacion: z.string() });
export type IdProveedorCreado = z.infer<typeof IdProveedorCreado>;

// — Órdenes de compra —

export const EstadoOrdenCompra = z.enum(['BORRADOR', 'APROBADA', 'RECIBIDA_PARCIAL', 'RECIBIDA', 'CERRADA', 'ANULADA']);
export type EstadoOrdenCompra = z.infer<typeof EstadoOrdenCompra>;
export const NOMBRES_ESTADO_OC: Readonly<Record<EstadoOrdenCompra, string>> = {
  BORRADOR: 'Borrador',
  APROBADA: 'Aprobada',
  RECIBIDA_PARCIAL: 'Recibida parcial',
  RECIBIDA: 'Recibida',
  CERRADA: 'Cerrada',
  ANULADA: 'Anulada',
};
export const MAX_LINEAS_OC = 200;

export const LineaOcEntrada = z.object({
  productoId: z.uuid({ error: 'Seleccione el producto' }),
  presentacionId: z.uuid({ error: 'Seleccione el empaque de compra' }),
  cantidad: CantidadPositiva,
  /** Por empaque de compra, antes de impuestos. */
  costoUnitario: CostoUnitario,
  descuentoPct: Porcentaje.default('0'),
});
export type LineaOcEntrada = z.input<typeof LineaOcEntrada>;

export const DatosOrdenCompra = z
  .object({
    proveedorId: z.uuid({ error: 'Seleccione el proveedor' }),
    bodegaId: z.uuid({ error: 'Seleccione la bodega que recibe' }),
    fechaEsperada: Fecha.nullable().default(null),
    observaciones: opcional(500),
    lineas: z.array(LineaOcEntrada).min(1, 'Agregue al menos un producto').max(MAX_LINEAS_OC, `Máximo ${MAX_LINEAS_OC} productos`),
  })
  .superRefine((d, ctx) => {
    const vistos = new Set<string>();
    d.lineas.forEach((l, i) => {
      if (vistos.has(l.productoId)) ctx.addIssue({ code: 'custom', path: ['lineas', i, 'productoId'], message: 'Producto repetido: sume la cantidad en una sola línea' });
      vistos.add(l.productoId);
    });
  });
export type DatosOrdenCompra = z.input<typeof DatosOrdenCompra>;
export type DatosOrdenCompraValidados = z.output<typeof DatosOrdenCompra>;

/** Anular o cerrar el saldo pendiente: queda el motivo en la OC y en auditoría. */
export const MotivoOc = z.object({ motivo: z.string().trim().min(10, 'Explique el motivo (mínimo 10 caracteres)').max(300) });
export type MotivoOc = z.input<typeof MotivoOc>;

export const FiltroOrdenesCompra = z.object({
  q: z.string().trim().max(100).optional(),
  estado: z.union([EstadoOrdenCompra, z.literal('PENDIENTES')]).optional(),
  proveedorId: z.uuid().optional(),
  bodegaId: z.uuid().optional(),
});

export const OcResumen = z.object({
  id: z.uuid(),
  numero: z.string(),
  estado: EstadoOrdenCompra,
  proveedor: z.object({ id: z.uuid(), razonSocial: z.string(), identificacion: z.string() }),
  bodega: z.object({ id: z.uuid(), codigo: z.string(), nombre: z.string(), sucursal: z.string() }),
  fecha: Fecha,
  fechaEsperada: Fecha.nullable(),
  lineas: z.number(),
  /** Avance de recepción en unidades base (0–100). Se omite en la vista ciega. */
  avancePct: z.string().optional(),
  /** Se omite sin la capacidad campo:ver_costos o en la vista ciega. */
  total: z.string().optional(),
  creadaPor: z.string(),
});
export type OcResumen = z.infer<typeof OcResumen>;

export const ListaOrdenesCompra = z.object({ elementos: z.array(OcResumen), hayMas: z.boolean(), ciega: z.boolean() });
export type ListaOrdenesCompra = z.infer<typeof ListaOrdenesCompra>;

export const LineaOc = z.object({
  id: z.uuid(),
  producto: z.object({
    id: z.uuid(),
    sku: z.string(),
    nombre: z.string(),
    unidadBase: z.string(),
    decimales: z.number(),
    controlaSerie: z.boolean(),
    referenciaProveedor: z.string().nullable(),
  }),
  presentacion: z.object({ id: z.uuid(), codigo: z.string(), factor: z.string() }),
  // — Se omiten en la vista ciega (el bodeguero cuenta sin saber cuánto se pidió) —
  cantidad: z.string().optional(),
  cantidadBase: z.string().optional(),
  cantidadRecibidaBase: z.string().optional(),
  // — Se omiten sin la capacidad campo:ver_costos o en la vista ciega —
  costoUnitario: z.string().optional(),
  descuentoPct: z.string().optional(),
  impuesto: z.object({ codigo: z.string(), tarifaPct: z.string() }).nullable().optional(),
  subtotal: z.string().optional(),
  valorImpuesto: z.string().optional(),
  total: z.string().optional(),
});
export type LineaOc = z.infer<typeof LineaOc>;

export const OcDetalle = OcResumen.extend({
  ciega: z.boolean(),
  proveedor: z.object({
    id: z.uuid(),
    razonSocial: z.string(),
    identificacion: z.string(),
    direccion: z.string().nullable(),
    ciudad: z.string().nullable(),
    telefono: z.string().nullable(),
    email: z.string().nullable(),
    plazoDias: z.number(),
  }),
  bodega: z.object({ id: z.uuid(), codigo: z.string(), nombre: z.string(), sucursal: z.string(), direccion: z.string().nullable(), ciudad: z.string().nullable() }),
  observaciones: z.string().nullable(),
  subtotal: z.string().optional(),
  impuestos: z.string().optional(),
  creadaPorId: z.uuid(),
  aprobadaPor: z.string().nullable(),
  aprobadaEn: z.iso.datetime().nullable(),
  creadoEn: z.iso.datetime(),
  lineasDetalle: z.array(LineaOc),
  /** Recepciones de esta OC, la más reciente primero. */
  recepciones: z.array(z.object({ id: z.uuid(), numero: z.string(), estado: z.enum(['EN_CONTEO', 'PENDIENTE_APROBACION', 'APROBADA', 'RECHAZADA']), creadoEn: z.iso.datetime() })),
});
export type OcDetalle = z.infer<typeof OcDetalle>;

export const IdOcCreada = z.object({ id: z.uuid(), numero: z.string() });
export type IdOcCreada = z.infer<typeof IdOcCreada>;

/** GET /compras/lineas-sugeridas — datos para armar una línea: empaques de compra y último costo. */
export const FiltroLineasSugeridas = z.object({
  proveedorId: z.uuid().optional(),
  productoIds: z
    .string()
    .transform((v) => [...new Set(v.split(',').map((x) => x.trim()).filter(Boolean))])
    .pipe(z.array(z.uuid()).min(1).max(MAX_LINEAS_OC)),
});

export const LineaSugerida = z.object({
  producto: z.object({
    id: z.uuid(),
    sku: z.string(),
    nombre: z.string(),
    unidadBase: z.string(),
    decimales: z.number(),
    estado: z.string(),
    esKit: z.boolean(),
    controlaSerie: z.boolean(),
  }),
  impuesto: z.object({ codigo: z.string(), tarifaPct: z.string() }).nullable(),
  /** Empaques de compra activos, el de mayor factor primero; incluye la unidad base si es de compra. */
  presentaciones: z.array(z.object({ id: z.uuid(), codigo: z.string(), factor: z.string() })),
  referenciaProveedor: z.string().nullable(),
  /** Costo por unidad base: último de este proveedor, si no el último de compra, si no el CPP. */
  costoBase: z.string().optional(),
  origenCosto: z.enum(['PROVEEDOR', 'ULTIMA_COMPRA', 'CPP', 'SIN_COSTO']).optional(),
});
export type LineaSugerida = z.infer<typeof LineaSugerida>;
export const LineasSugeridas = z.array(LineaSugerida);

// — Recepción ciega (CB-07 barrera 1) —

export const EstadoRecepcion = z.enum(['EN_CONTEO', 'PENDIENTE_APROBACION', 'APROBADA', 'RECHAZADA']);
export type EstadoRecepcion = z.infer<typeof EstadoRecepcion>;
export const NOMBRES_ESTADO_RECEPCION: Readonly<Record<EstadoRecepcion, string>> = {
  EN_CONTEO: 'En conteo',
  PENDIENTE_APROBACION: 'Por aprobar',
  APROBADA: 'Aprobada',
  RECHAZADA: 'Rechazada',
};

export const TipoDiscrepancia = z.enum(['FALTANTE', 'SOBRANTE', 'AVERIA']);
export type TipoDiscrepancia = z.infer<typeof TipoDiscrepancia>;
export const NOMBRES_DISCREPANCIA: Readonly<Record<TipoDiscrepancia, string>> = { FALTANTE: 'Faltante', SOBRANTE: 'Sobrante', AVERIA: 'Avería' };

const Dinero = z
  .string()
  .trim()
  .regex(/^\d{1,15}(\.\d{1,2})?$/, 'Valor con hasta 2 decimales (use punto)');

/** Lo contado de un producto, en unidad base. Las series son solo de las unidades en buen estado. */
export const LineaConteo = z.object({
  productoId: z.uuid({ error: 'Producto inválido' }),
  contadaBase: CantidadNoNegativa,
  averiadaBase: CantidadNoNegativa.default('0'),
  series: z.array(NumeroSerie).max(500).default([]),
  observacion: opcional(200),
});
export type LineaConteo = z.input<typeof LineaConteo>;

export const NuevaRecepcion = z
  .object({
    ordenCompraId: z.uuid(),
    facturaNumero: z
      .string()
      .trim()
      .toUpperCase()
      .min(1, 'Escriba el número de la factura del proveedor')
      .max(40)
      .regex(/^[A-Z0-9-]+$/, 'Solo letras, números y guion'),
    remisionProveedor: opcional(40),
    /** Según la factura del proveedor: se prorratean al costo y llevan la recepción a aprobación. */
    valorFlete: Dinero.default('0'),
    valorSeguro: Dinero.default('0'),
    lineas: z.array(LineaConteo).min(1, 'Cuente al menos un producto').max(MAX_LINEAS_OC + 50),
  })
  .superRefine((d, ctx) => {
    const vistos = new Set<string>();
    d.lineas.forEach((l, i) => {
      if (vistos.has(l.productoId)) ctx.addIssue({ code: 'custom', path: ['lineas', i, 'productoId'], message: 'Producto repetido en el conteo' });
      vistos.add(l.productoId);
    });
  });
export type NuevaRecepcion = z.input<typeof NuevaRecepcion>;
export type NuevaRecepcionValidada = z.output<typeof NuevaRecepcion>;

/** Respuesta al bodeguero: no revela lo pedido, solo si la recepción quedó en revisión y por qué. */
export const RecepcionRegistrada = z.object({
  id: z.uuid(),
  numero: z.string(),
  estado: z.enum(['PENDIENTE_APROBACION', 'APROBADA']),
  revision: z.array(z.enum(['DIFERENCIAS', 'GASTOS'])),
});
export type RecepcionRegistrada = z.infer<typeof RecepcionRegistrada>;

export const DecisionSobrante = z.object({
  lineaId: z.uuid(),
  aceptar: z.boolean(),
  /** Obligatorio al aceptar un producto que la OC no pedía (costo por unidad base). */
  costoUnitarioBase: CostoUnitario.optional(),
});

export const AprobacionRecepcion = z.object({
  /** Decisión sobre cada sobrante; si falta, el sobrante se devuelve al proveedor. */
  decisiones: z.array(DecisionSobrante).max(300).default([]),
  /** El proveedor no entregará lo que falta: la OC deja de esperarlo. */
  cerrarSaldo: z.boolean().default(false),
  /** Corrección del gerente a lo digitado según la factura. */
  valorFlete: Dinero.optional(),
  valorSeguro: Dinero.optional(),
  observacion: opcional(300),
});
export type AprobacionRecepcion = z.input<typeof AprobacionRecepcion>;
export type AprobacionRecepcionValidada = z.output<typeof AprobacionRecepcion>;

export const RechazoRecepcion = z.object({ motivo: z.string().trim().min(10, 'Explique el motivo (mínimo 10 caracteres)').max(300) });

export const FiltroRecepciones = z.object({
  q: z.string().trim().max(100).optional(),
  estado: EstadoRecepcion.optional(),
  ordenCompraId: z.uuid().optional(),
});

export const RecepcionResumen = z.object({
  id: z.uuid(),
  numero: z.string(),
  estado: EstadoRecepcion,
  ordenCompra: z.object({ id: z.uuid(), numero: z.string() }),
  proveedor: z.object({ id: z.uuid(), razonSocial: z.string(), identificacion: z.string() }),
  bodega: z.object({ id: z.uuid(), codigo: z.string(), nombre: z.string(), sucursal: z.string() }),
  facturaNumero: z.string().nullable(),
  fechaContable: Fecha,
  creadoEn: z.iso.datetime(),
  recibidoPor: z.string(),
  aprobadaPor: z.string().nullable(),
  /** Discrepancias del acta. Se omite en la vista ciega. */
  discrepancias: z.number().optional(),
  /** Valor causado en CxP. Se omite sin la capacidad campo:ver_costos o en la vista ciega. */
  total: z.string().nullable().optional(),
});
export type RecepcionResumen = z.infer<typeof RecepcionResumen>;

export const ListaRecepciones = z.object({ elementos: z.array(RecepcionResumen), hayMas: z.boolean(), ciega: z.boolean() });
export type ListaRecepciones = z.infer<typeof ListaRecepciones>;

export const LineaRecepcion = z.object({
  id: z.uuid(),
  producto: z.object({ id: z.uuid(), sku: z.string(), nombre: z.string(), unidadBase: z.string(), decimales: z.number(), controlaSerie: z.boolean() }),
  /** null = producto que la OC no pedía. */
  lineaOcId: z.uuid().nullable(),
  presentacion: z.object({ codigo: z.string(), factor: z.string() }).nullable(),
  contadaBase: z.string(),
  averiadaBase: z.string(),
  series: z.array(z.string()),
  // — Se omiten en la vista ciega —
  /** Lo que la OC esperaba al momento de esta recepción. */
  esperadaBase: z.string().optional(),
  aceptadaBase: z.string().optional(),
  // — Se omiten sin la capacidad campo:ver_costos o en la vista ciega —
  costoOcBase: z.string().nullable().optional(),
  costoEntradaBase: z.string().nullable().optional(),
});
export type LineaRecepcion = z.infer<typeof LineaRecepcion>;

export const ItemActa = z.object({
  id: z.uuid(),
  tipo: TipoDiscrepancia,
  producto: z.object({ id: z.uuid(), sku: z.string(), nombre: z.string(), unidadBase: z.string() }),
  recepcionLineaId: z.uuid().nullable(),
  cantidadBase: z.string(),
  observacion: z.string().nullable(),
  estado: z.enum(['PENDIENTE', 'APROBADO', 'RECHAZADO', 'ANULADO']),
  decididaPor: z.string().nullable(),
  decididaEn: z.iso.datetime().nullable(),
});
export type ItemActa = z.infer<typeof ItemActa>;

/** RF-08 · Costo que dejó la recepción y su efecto sobre el margen mínimo. */
export const CostoActualizado = z.object({
  producto: z.object({ id: z.uuid(), sku: z.string(), nombre: z.string(), unidadBase: z.string() }),
  costoEntrada: z.string(),
  cppAnterior: z.string(),
  cppNuevo: z.string(),
  margenMinimoPct: z.string(),
  /** Precio por unidad base que cubre el margen mínimo con el nuevo CPP. */
  precioMinimo: z.string(),
  /** Menor precio vigente en listas de precios (por unidad base, sin IVA); null si aún no tiene. */
  precioVigente: z.string().nullable(),
  erosiona: z.boolean(),
});
export type CostoActualizado = z.infer<typeof CostoActualizado>;

export const CuentaPorPagarCausada = z.object({
  id: z.uuid(),
  numero: z.string(),
  fechaEmision: Fecha,
  fechaVencimiento: Fecha,
  subtotal: z.string(),
  impuestos: z.string(),
  retenciones: z.string(),
  total: z.string(),
  saldo: z.string(),
  prontoPagoPct: z.string(),
  prontoPagoHasta: Fecha.nullable(),
  estado: z.string(),
});
export type CuentaPorPagarCausada = z.infer<typeof CuentaPorPagarCausada>;

export const RecepcionDetalle = RecepcionResumen.extend({
  ciega: z.boolean(),
  remisionProveedor: z.string().nullable(),
  /** Nota de quien decidió (motivo del rechazo u observación de la aprobación). */
  observacion: z.string().nullable(),
  recibidoPorId: z.uuid(),
  aprobadaEn: z.iso.datetime().nullable(),
  valorFlete: z.string().optional(),
  valorSeguro: z.string().optional(),
  lineasDetalle: z.array(LineaRecepcion),
  /** Se omite en la vista ciega. */
  acta: z.array(ItemActa).optional(),
  /** Tras la aprobación. Se omite sin campo:ver_costos o en la vista ciega. */
  costos: z.array(CostoActualizado).optional(),
  cuentaPorPagar: CuentaPorPagarCausada.nullable().optional(),
});
export type RecepcionDetalle = z.infer<typeof RecepcionDetalle>;