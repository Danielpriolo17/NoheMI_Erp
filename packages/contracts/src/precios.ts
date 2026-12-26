/**
 * Contratos de listas de precios, descuentos por volumen y liquidación de precios (RF-12):
 * tarifa por segmento, escalas por cantidad y piso de margen mínimo sobre el costo promedio.
 */
import { z } from 'zod';
import { EstadoRegistro } from './fiscal';

export const SegmentoCliente = z.enum(['MOSTRADOR', 'MAYORISTA', 'CONTRATISTA', 'INSTITUCIONAL']);
export type SegmentoCliente = z.infer<typeof SegmentoCliente>;
export const NOMBRES_SEGMENTO: Readonly<Record<SegmentoCliente, string>> = {
  MOSTRADOR: 'Mostrador',
  MAYORISTA: 'Mayorista',
  CONTRATISTA: 'Contratista / maestro de obra',
  INSTITUCIONAL: 'Institucional',
};

/** Precio sin IVA por unidad de venta, con hasta 6 decimales. */
export const PrecioVenta = z
  .string()
  .trim()
  .regex(/^\d{1,13}(\.\d{1,6})?$/, 'Precio con hasta 6 decimales (use punto)')
  .refine((v) => Number(v) > 0, 'El precio debe ser mayor que cero');

const PorcentajeDescuento = z
  .string()
  .trim()
  .regex(/^\d{1,3}(\.\d{1,2})?$/, 'Porcentaje con hasta 2 decimales');

// — Listas —

const DatosLista = z.object({
  nombre: z.string().trim().min(3, 'Mínimo 3 caracteres').max(80, 'Máximo 80 caracteres'),
  segmento: SegmentoCliente,
  descripcion: z.string().trim().max(200, 'Máximo 200 caracteres').nullable().default(null),
});

/** POST /ventas/listas */
export const NuevaListaPrecio = DatosLista.extend({
  codigo: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_-]{2,20}$/, 'De 2 a 20 letras, números, guiones o guion bajo'),
});
export type NuevaListaPrecio = z.input<typeof NuevaListaPrecio>;
export type NuevaListaPrecioValidada = z.output<typeof NuevaListaPrecio>;

/** PUT /ventas/listas/:id */
export const EdicionListaPrecio = DatosLista.extend({ estado: EstadoRegistro });
export type EdicionListaPrecio = z.input<typeof EdicionListaPrecio>;
export type EdicionListaPrecioValidada = z.output<typeof EdicionListaPrecio>;

export const ListaPrecioResumen = z.object({
  id: z.uuid(),
  codigo: z.string(),
  nombre: z.string(),
  segmento: SegmentoCliente,
  descripcion: z.string().nullable(),
  predeterminada: z.boolean(),
  estado: EstadoRegistro,
  /** Presentaciones de venta con precio en la lista. */
  precios: z.number(),
  escalas: z.number(),
  actualizadoEn: z.string(),
});
export type ListaPrecioResumen = z.infer<typeof ListaPrecioResumen>;

/** GET /ventas/listas */
export const ListasPrecios = z.array(ListaPrecioResumen);
export type ListasPrecios = z.infer<typeof ListasPrecios>;

/** GET /ventas/listas/opciones · las activas, para elegir al vender o cotizar. */
export const OpcionesListas = z.array(ListaPrecioResumen.pick({ id: true, codigo: true, nombre: true, segmento: true, predeterminada: true }));
export type OpcionesListas = z.infer<typeof OpcionesListas>;

// — Precios de una lista —

export const FiltroPreciosLista = z.object({
  q: z.string().trim().max(100).optional(),
  categoriaId: z.uuid().optional(),
  /** SIN_PRECIO: presentaciones de venta aún sin precio; BAJO_MARGEN: por debajo del piso. */
  vista: z.enum(['TODOS', 'SIN_PRECIO', 'BAJO_MARGEN']).default('TODOS'),
  pagina: z.coerce.number().int().min(1).max(10_000).default(1),
});
export type FiltroPreciosLista = z.input<typeof FiltroPreciosLista>;

export const PrecioPresentacion = z.object({
  productoUnidadId: z.uuid(),
  unidad: z.string(),
  factor: z.string(),
  predeterminada: z.boolean(),
  /** Sin IVA, por unidad de venta; null si la lista no la tiene. */
  precio: z.string().nullable(),
  precioConIva: z.string().nullable(),
  /** Precio en la lista predeterminada (respaldo cuando esta lista no tiene precio). */
  referencia: z.string().nullable(),
  actualizadoEn: z.string().nullable(),
  // — con campo:ver_costos —
  /** Costo promedio de la presentación (CPP × factor). */
  costo: z.string().optional(),
  /** Precio mínimo sin IVA según el margen mínimo de la categoría. */
  precioMinimo: z.string().nullable().optional(),
  // — con campo:ver_margenes —
  /** Margen sobre el costo: (precio − costo) / costo. */
  margenPct: z.string().nullable().optional(),
  bajoMargen: z.boolean().optional(),
});
export type PrecioPresentacion = z.infer<typeof PrecioPresentacion>;

export const FilaPreciosProducto = z.object({
  producto: z.object({
    id: z.uuid(),
    sku: z.string(),
    nombre: z.string(),
    categoria: z.string(),
    esKit: z.boolean(),
    ivaPct: z.string(),
    margenMinimoPct: z.string(),
  }),
  presentaciones: z.array(PrecioPresentacion),
});
export type FilaPreciosProducto = z.infer<typeof FilaPreciosProducto>;

/** GET /ventas/listas/:id/precios */
export const PreciosLista = z.object({
  elementos: z.array(FilaPreciosProducto),
  total: z.number(),
  pagina: z.number(),
  porPagina: z.number(),
});
export type PreciosLista = z.infer<typeof PreciosLista>;

export const MAX_CAMBIOS_PRECIO = 500;

/** PUT /ventas/listas/:id/precios · null retira el precio de la lista. */
export const CambiosPrecio = z.object({
  cambios: z
    .array(z.object({ productoUnidadId: z.uuid(), precio: PrecioVenta.nullable() }))
    .min(1, 'No hay cambios')
    .max(MAX_CAMBIOS_PRECIO, `Máximo ${MAX_CAMBIOS_PRECIO} cambios por vez`)
    .refine((c) => new Set(c.map((x) => x.productoUnidadId)).size === c.length, 'Presentación repetida'),
});
export type CambiosPrecio = z.infer<typeof CambiosPrecio>;
/** Un precio por debajo del margen mínimo de su categoría se rechaza (MARGEN_MINIMO). */
export const PreciosGuardados = z.object({ actualizados: z.number() });
export type PreciosGuardados = z.infer<typeof PreciosGuardados>;

export const REDONDEOS = ['0', '10', '50', '100', '500', '1000'] as const;
const Redondeo = z.enum(REDONDEOS).default('50');

const PorcentajeAjuste = z
  .string()
  .trim()
  .regex(/^-?\d{1,3}(\.\d{1,2})?$/, 'Porcentaje con hasta 2 decimales')
  .refine((v) => Number(v) >= -50 && Number(v) <= 300, 'Entre −50 % y 300 %');

/**
 * POST /ventas/listas/:id/ajuste-masivo(/vista-previa). El redondeo se aplica al precio con
 * IVA (lo que ve el cliente) y de ahí se calcula el precio sin IVA.
 */
export const AjusteMasivo = z.discriminatedUnion('modo', [
  z.object({
    modo: z.literal('PORCENTAJE'),
    porcentaje: PorcentajeAjuste,
    categoriaId: z.uuid().nullable().default(null),
    redondeo: Redondeo,
  }),
  z.object({
    modo: z.literal('COPIA_LISTA'),
    origenId: z.uuid({ error: 'Seleccione la lista de origen' }),
    porcentaje: PorcentajeAjuste.default('0'),
    categoriaId: z.uuid().nullable().default(null),
    /** Si es falso solo llena las presentaciones que aún no tienen precio. */
    sobrescribir: z.boolean().default(false),
    redondeo: Redondeo,
  }),
  z.object({
    modo: z.literal('POR_MARGEN'),
    margenPct: z
      .string()
      .trim()
      .regex(/^\d{1,3}(\.\d{1,2})?$/, 'Porcentaje con hasta 2 decimales')
      .refine((v) => Number(v) > 0 && Number(v) <= 500, 'Entre 0 % y 500 %'),
    categoriaId: z.uuid().nullable().default(null),
    sobrescribir: z.boolean().default(false),
    redondeo: Redondeo,
  }),
]);
export type AjusteMasivo = z.input<typeof AjusteMasivo>;
export type AjusteMasivoValidado = z.output<typeof AjusteMasivo>;

export const VistaAjusteMasivo = z.object({
  afectados: z.number(),
  /** Sin costo (por margen) o sin precio de origen. */
  omitidos: z.number(),
  /** Quedarían por debajo del margen mínimo de su categoría: no se aplican. */
  bajoMargen: z.number(),
  ejemplos: z.array(
    z.object({
      sku: z.string(),
      nombre: z.string(),
      unidad: z.string(),
      antesConIva: z.string().nullable(),
      despuesConIva: z.string(),
    }),
  ),
});
export type VistaAjusteMasivo = z.infer<typeof VistaAjusteMasivo>;

/** GET /ventas/listas/:id/historial/:productoUnidadId */
export const HistorialPrecio = z.array(
  z.object({
    precioAnterior: z.string().nullable(),
    precioNuevo: z.string().nullable(),
    origen: z.enum(['MANUAL', 'AJUSTE_PORCENTAJE', 'COPIA_LISTA', 'POR_MARGEN']),
    usuario: z.string(),
    en: z.string(),
  }),
);
export type HistorialPrecio = z.infer<typeof HistorialPrecio>;

// — Descuentos por volumen —

export const AlcanceEscala = z.enum(['LISTA', 'CATEGORIA', 'PRODUCTO']);
export type AlcanceEscala = z.infer<typeof AlcanceEscala>;

/** POST /ventas/listas/:id/escalas */
export const NuevaEscala = z
  .object({
    alcance: AlcanceEscala,
    productoId: z.uuid().nullable().default(null),
    categoriaId: z.uuid().nullable().default(null),
    /** Desde esta cantidad, en la unidad base del producto. */
    cantidadMinimaBase: z
      .string()
      .trim()
      .regex(/^\d{1,10}(\.\d{1,4})?$/, 'Cantidad con hasta 4 decimales (use punto)')
      .refine((v) => Number(v) > 0, 'Debe ser mayor que cero'),
    descuentoPct: PorcentajeDescuento.refine((v) => Number(v) > 0 && Number(v) <= 90, 'Entre 0 % y 90 %'),
  })
  .superRefine((e, ctx) => {
    if (e.alcance === 'PRODUCTO' && !e.productoId) ctx.addIssue({ code: 'custom', path: ['productoId'], message: 'Seleccione el producto' });
    if (e.alcance === 'CATEGORIA' && !e.categoriaId) ctx.addIssue({ code: 'custom', path: ['categoriaId'], message: 'Seleccione la categoría' });
  });
export type NuevaEscala = z.input<typeof NuevaEscala>;
export type NuevaEscalaValidada = z.output<typeof NuevaEscala>;

export const EscalaDescuento = z.object({
  id: z.uuid(),
  alcance: AlcanceEscala,
  producto: z.object({ id: z.uuid(), sku: z.string(), nombre: z.string(), unidadBase: z.string() }).nullable(),
  categoria: z.object({ id: z.uuid(), ruta: z.string() }).nullable(),
  cantidadMinimaBase: z.string(),
  descuentoPct: z.string(),
});
export type EscalaDescuento = z.infer<typeof EscalaDescuento>;
export const EscalasDescuento = z.array(EscalaDescuento);
export type EscalasDescuento = z.infer<typeof EscalasDescuento>;

// — Liquidación (precios dinámicos al vender o cotizar) —

export const MAX_LINEAS_LIQUIDACION = 200;

/** POST /ventas/precios/liquidar */
export const SolicitudLiquidacion = z.object({
  /** Sin lista: la del cliente o, sin cliente, la predeterminada (mostrador). */
  listaPrecioId: z.uuid().nullable().default(null),
  /** Al identificar al cliente se aplica automáticamente su lista de precios. */
  clienteId: z.uuid().nullable().default(null),
  lineas: z
    .array(
      z.object({
        productoUnidadId: z.uuid(),
        cantidad: z
          .string()
          .trim()
          .regex(/^\d{1,10}(\.\d{1,4})?$/, 'Cantidad con hasta 4 decimales (use punto)')
          .refine((v) => Number(v) > 0, 'Debe ser mayor que cero'),
        descuentoManualPct: PorcentajeDescuento.refine((v) => Number(v) < 100, 'Menor que 100 %').default('0'),
      }),
    )
    .min(1)
    .max(MAX_LINEAS_LIQUIDACION),
});
export type SolicitudLiquidacion = z.input<typeof SolicitudLiquidacion>;
export type SolicitudLiquidacionValidada = z.output<typeof SolicitudLiquidacion>;

export const EstadoMargen = z.enum(['OK', 'LIMITADO', 'SIN_COSTO']);
export type EstadoMargen = z.infer<typeof EstadoMargen>;

export const LineaLiquidada = z.object({
  productoUnidadId: z.uuid(),
  productoId: z.uuid(),
  sku: z.string(),
  nombre: z.string(),
  unidad: z.string(),
  factor: z.string(),
  cantidad: z.string(),
  cantidadBase: z.string(),
  /** Lista de donde salió el precio (la predeterminada si la del cliente no lo tiene). */
  listaAplicada: z.object({ id: z.uuid(), nombre: z.string() }).nullable(),
  precioLista: z.string().nullable(),
  descuentoVolumenPct: z.string(),
  descuentoManualPct: z.string(),
  precioUnitario: z.string(),
  precioUnitarioConIva: z.string(),
  ivaPct: z.string(),
  subtotal: z.string(),
  iva: z.string(),
  total: z.string(),
  /** LIMITADO: el descuento por volumen se recortó para respetar el margen mínimo. */
  estadoMargen: EstadoMargen,
  /** Máximo descuento manual que admite el margen mínimo (null sin costo). */
  descuentoMaximoPct: z.string().nullable(),
  /** El descuento manual supera el libre: requiere PIN de supervisor al vender. */
  requiereAutorizacion: z.boolean(),
  /** SIN_PRECIO o MARGEN_MINIMO: la línea no se puede vender así. */
  error: z.object({ codigo: z.enum(['SIN_PRECIO', 'MARGEN_MINIMO']), mensaje: z.string() }).nullable(),
  // — con campo:ver_costos —
  precioMinimo: z.string().nullable().optional(),
});
export type LineaLiquidada = z.infer<typeof LineaLiquidada>;

export const Liquidacion = z.object({
  lista: z.object({ id: z.uuid(), codigo: z.string(), nombre: z.string() }),
  cliente: z.object({ id: z.uuid(), razonSocial: z.string() }).nullable(),
  descuentoLibrePct: z.string(),
  lineas: z.array(LineaLiquidada),
  subtotal: z.string(),
  iva: z.string(),
  total: z.string(),
  /** Alguna línea tiene error: no se puede vender así. */
  bloqueada: z.boolean(),
  requiereAutorizacion: z.boolean(),
});
export type Liquidacion = z.infer<typeof Liquidacion>;