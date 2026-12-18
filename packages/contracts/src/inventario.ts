/**
 * Contratos de inventario (RF-06, RF-09, RF-11): existencias, Kardex valorizado y ajustes.
 * Cantidades y costos viajan como texto decimal con punto (sin pérdida de precisión).
 */
import { z } from 'zod';

const uuid = (mensaje: string) => z.uuid({ error: mensaje });
const Fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use el formato AAAA-MM-DD');

/** Cantidad positiva con hasta 4 decimales. */
export const CantidadPositiva = z
  .string()
  .trim()
  .regex(/^\d{1,12}(\.\d{1,4})?$/, 'Cantidad con hasta 4 decimales (use punto)')
  .refine((v) => Number(v) > 0, 'Debe ser mayor que cero');

/** Costo unitario en pesos, hasta 6 decimales. */
export const CostoUnitario = z.string().trim().regex(/^\d{1,13}(\.\d{1,6})?$/, 'Costo con hasta 6 decimales (use punto)');

/** Número de serie del fabricante (se guarda en mayúsculas). */
export const NumeroSerie = z
  .string()
  .trim()
  .min(2, 'Serie muy corta')
  .max(80, 'Máximo 80 caracteres')
  .regex(/^[A-Za-z0-9][A-Za-z0-9._/-]*$/, 'Letras, números, punto, guion o barra')
  .transform((v) => v.toUpperCase());

// — Existencias —

export const BodegaRef = z.object({ id: z.uuid(), codigo: z.string(), nombre: z.string() });
export type BodegaRef = z.infer<typeof BodegaRef>;

/** GET /api/v1/inventario/bodegas — bodegas activas que el usuario puede operar. */
export const ListaBodegas = z.array(
  BodegaRef.extend({
    sucursal: z.string(),
    sucursalId: z.uuid(),
    tipo: z.string(),
    esVirtual: z.boolean(),
    permiteFacturacion: z.boolean(),
    /** Recibe mercancía de proveedores (destino de las órdenes de compra). */
    permiteRecepcion: z.boolean(),
  }),
);
export type ListaBodegas = z.infer<typeof ListaBodegas>;

export const FiltroExistencias = z.object({
  q: z.string().trim().max(100).optional(),
  bodegaId: z.uuid().optional(),
  categoriaId: z.uuid().optional(),
  /** true (por defecto): solo filas con existencia física. */
  conSaldo: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  limite: z.coerce.number().int().min(1).max(200).default(50),
  desde: z.coerce.number().int().min(0).default(0),
});
export type FiltroExistencias = z.input<typeof FiltroExistencias>;

export const Existencia = z.object({
  producto: z.object({
    id: z.uuid(),
    sku: z.string(),
    nombre: z.string(),
    unidadBase: z.object({ codigo: z.string(), decimales: z.number() }),
    controlaSerie: z.boolean(),
  }),
  bodega: BodegaRef,
  fisico: z.string(),
  disponible: z.string(),
  reservado: z.string(),
  custodia: z.string(),
  bloqueado: z.boolean(),
  /** «12 ROLLO + 50 M» (RF-06). */
  equivalencia: z.string(),
  /** Solo con campo:ver_costos. */
  cpp: z.string().optional(),
  /** Solo con campo:ver_valorizado. */
  valor: z.string().optional(),
});
export type Existencia = z.infer<typeof Existencia>;

/** GET /api/v1/inventario/existencias */
export const ResultadoExistencias = z.object({
  elementos: z.array(Existencia),
  hayMas: z.boolean(),
  /** Valor total del filtro (solo con campo:ver_valorizado). */
  valorTotal: z.string().optional(),
});
export type ResultadoExistencias = z.infer<typeof ResultadoExistencias>;

/** GET /api/v1/inventario/existencias/producto/:id — resumen para la ficha. */
export const ExistenciasProducto = z.object({
  porBodega: z.array(Existencia),
  total: z.object({ fisico: z.string(), disponible: z.string(), equivalencia: z.string() }),
  cpp: z.string().optional(),
  valor: z.string().optional(),
});
export type ExistenciasProducto = z.infer<typeof ExistenciasProducto>;

// — Kardex —

export const TipoMovimientoKardex = z.enum([
  'ENTRADA_COMPRA',
  'ENTRADA_TRASLADO',
  'ENTRADA_DEVOLUCION_CLIENTE',
  'ENTRADA_CANCELACION_CUSTODIA',
  'ENTRADA_AJUSTE',
  'ENTRADA_KIT_COMPONENTE_DEVUELTO',
  'SALIDA_VENTA',
  'SALIDA_TRASLADO',
  'SALIDA_DEVOLUCION_PROVEEDOR',
  'SALIDA_AJUSTE',
  'SALIDA_MERMA_CORTE',
  'SALIDA_AVERIA',
]);
export type TipoMovimientoKardex = z.infer<typeof TipoMovimientoKardex>;

export const NOMBRES_MOVIMIENTO_KARDEX: Readonly<Record<TipoMovimientoKardex, string>> = {
  ENTRADA_COMPRA: 'Compra',
  ENTRADA_TRASLADO: 'Traslado recibido',
  ENTRADA_DEVOLUCION_CLIENTE: 'Devolución de cliente',
  ENTRADA_CANCELACION_CUSTODIA: 'Cancelación de custodia',
  ENTRADA_AJUSTE: 'Ajuste (entrada)',
  ENTRADA_KIT_COMPONENTE_DEVUELTO: 'Componente de kit devuelto',
  SALIDA_VENTA: 'Venta',
  SALIDA_TRASLADO: 'Traslado enviado',
  SALIDA_DEVOLUCION_PROVEEDOR: 'Devolución a proveedor',
  SALIDA_AJUSTE: 'Ajuste (salida)',
  SALIDA_MERMA_CORTE: 'Merma de corte',
  SALIDA_AVERIA: 'Avería',
};

export const FiltroKardex = z.object({
  productoId: z.uuid({ error: 'Seleccione un producto' }),
  bodegaId: z.uuid().optional(),
  desde: Fecha.optional(),
  hasta: Fecha.optional(),
  limite: z.coerce.number().int().min(1).max(500).default(100),
  /** Paginación hacia atrás: id del último movimiento recibido. */
  antesDe: z.string().regex(/^\d+$/).optional(),
});
export type FiltroKardex = z.input<typeof FiltroKardex>;

export const MovimientoKardex = z.object({
  id: z.string(),
  fecha: z.string(),
  fechaContable: z.string(),
  bodega: BodegaRef,
  tipo: TipoMovimientoKardex,
  naturaleza: z.enum(['ENTRADA', 'SALIDA']),
  cantidad: z.string(),
  saldoAnterior: z.string(),
  saldoNuevo: z.string(),
  documento: z.object({ tipo: z.string(), id: z.uuid(), numero: z.string() }),
  usuario: z.string(),
  /** Solo con campo:ver_costos. */
  costoUnitario: z.string().optional(),
  costoTotal: z.string().optional(),
  cppAnterior: z.string().optional(),
  cppNuevo: z.string().optional(),
});
export type MovimientoKardex = z.infer<typeof MovimientoKardex>;

/** GET /api/v1/inventario/kardex — del más reciente al más antiguo. */
export const ResultadoKardex = z.object({
  producto: z.object({ id: z.uuid(), sku: z.string(), nombre: z.string(), unidadBase: z.string() }),
  elementos: z.array(MovimientoKardex),
  /** Cursor para la página siguiente (más antigua); null si no hay más. */
  siguiente: z.string().nullable(),
});
export type ResultadoKardex = z.infer<typeof ResultadoKardex>;

// — Ajustes (RF-11) —

export const MotivoAjuste = z.enum(['INVENTARIO_INICIAL', 'ERROR_DIGITACION', 'MERMA', 'ROTURA', 'ROBO']);
export type MotivoAjuste = z.infer<typeof MotivoAjuste>;

export const NOMBRES_MOTIVO_AJUSTE: Readonly<Record<MotivoAjuste, string>> = {
  INVENTARIO_INICIAL: 'Inventario inicial',
  ERROR_DIGITACION: 'Error de digitación',
  MERMA: 'Merma',
  ROTURA: 'Rotura o avería',
  ROBO: 'Robo o pérdida',
};

export const EstadoAjuste = z.enum(['PENDIENTE', 'APROBADO', 'RECHAZADO', 'ANULADO']);
export type EstadoAjuste = z.infer<typeof EstadoAjuste>;

export const LineaAjusteEntrada = z.object({
  productoId: uuid('Seleccione el producto'),
  /** Presentación en la que se cuenta (por defecto, la unidad base). */
  presentacionId: z.uuid().optional(),
  sentido: z.enum(['ENTRADA', 'SALIDA']),
  cantidad: CantidadPositiva,
  /** Por unidad de la presentación elegida; solo entradas. Vacío = lo asigna quien aprueba. */
  costoUnitario: CostoUnitario.nullable().default(null),
  series: z.array(NumeroSerie).max(500, 'Máximo 500 series por línea').default([]),
});
export type LineaAjusteEntrada = z.input<typeof LineaAjusteEntrada>;

/** POST /api/v1/inventario/ajustes — propuesta; solo afecta el Kardex al aprobarse. */
export const NuevoAjuste = z.object({
  bodegaId: uuid('Seleccione la bodega'),
  motivo: MotivoAjuste,
  justificacion: z.string().trim().min(10, 'Explique el ajuste (mínimo 10 caracteres)').max(500),
  lineas: z.array(LineaAjusteEntrada).min(1, 'Agregue al menos un producto').max(300, 'Máximo 300 líneas'),
});
export type NuevoAjuste = z.input<typeof NuevoAjuste>;
export type NuevoAjusteValidado = z.output<typeof NuevoAjuste>;

/** POST /api/v1/inventario/ajustes/:id/aprobar — quien aprueba puede fijar costos (por unidad base). */
export const AprobacionAjuste = z.object({
  costos: z.array(z.object({ productoId: z.uuid(), costoUnitario: CostoUnitario })).max(300).default([]),
});
export type AprobacionAjuste = z.input<typeof AprobacionAjuste>;

export const RechazoAjuste = z.object({
  motivo: z.string().trim().min(10, 'Explique el rechazo (mínimo 10 caracteres)').max(500),
});
export type RechazoAjuste = z.infer<typeof RechazoAjuste>;

const PersonaRef = z.object({ id: z.uuid(), nombre: z.string() });

export const AjusteResumen = z.object({
  id: z.uuid(),
  numero: z.string(),
  bodega: BodegaRef,
  motivo: MotivoAjuste,
  estado: EstadoAjuste,
  justificacion: z.string(),
  lineas: z.number(),
  solicitadoPor: PersonaRef,
  aprobadoPor: PersonaRef.nullable(),
  creadoEn: z.string(),
  decididoEn: z.string().nullable(),
  /** Solo con campo:ver_costos y si todas las líneas tienen costo. */
  valorTotal: z.string().nullable().optional(),
});
export type AjusteResumen = z.infer<typeof AjusteResumen>;

export const FiltroAjustes = z.object({
  estado: EstadoAjuste.optional(),
  bodegaId: z.uuid().optional(),
  limite: z.coerce.number().int().min(1).max(100).default(50),
  desde: z.coerce.number().int().min(0).default(0),
});
export type FiltroAjustes = z.input<typeof FiltroAjustes>;

/** GET /api/v1/inventario/ajustes */
export const ListaAjustes = z.object({ elementos: z.array(AjusteResumen), hayMas: z.boolean() });
export type ListaAjustes = z.infer<typeof ListaAjustes>;

export const LineaAjuste = z.object({
  id: z.uuid(),
  producto: z.object({
    id: z.uuid(),
    sku: z.string(),
    nombre: z.string(),
    unidadBase: z.object({ codigo: z.string(), decimales: z.number() }),
    controlaSerie: z.boolean(),
  }),
  /** Con signo: + entra, − sale (unidad base). */
  cantidadBase: z.string(),
  series: z.array(z.string()),
  /** Solo con campo:ver_costos. null = por asignar. */
  costoUnitario: z.string().nullable().optional(),
  costoTotal: z.string().nullable().optional(),
  /** CPP vigente, de referencia para quien aprueba (solo con campo:ver_costos). */
  cpp: z.string().optional(),
  /** Existencia actual en la bodega del ajuste. */
  disponible: z.string(),
});
export type LineaAjuste = z.infer<typeof LineaAjuste>;

/** GET /api/v1/inventario/ajustes/:id */
export const AjusteDetalle = AjusteResumen.extend({
  lineasDetalle: z.array(LineaAjuste),
  /** Motivo escrito por quien rechazó. */
  motivoRechazo: z.string().nullable(),
  /** Conteo cíclico del que nació el ajuste (RF-11). */
  conteo: z.object({ id: z.uuid(), numero: z.string() }).nullable(),
});
export type AjusteDetalle = z.infer<typeof AjusteDetalle>;

export const IdAjusteCreado = z.object({ id: z.uuid(), numero: z.string() });
export type IdAjusteCreado = z.infer<typeof IdAjusteCreado>;

// — Parámetros de stock, alertas y sugerencias de compra (RF-08 / RF-09) —

/** Cantidad ≥ 0 con hasta 4 decimales. */
export const CantidadNoNegativa = z
  .string()
  .trim()
  .regex(/^\d{1,12}(\.\d{1,4})?$/, 'Cantidad con hasta 4 decimales (use punto)');

/** PUT /api/v1/inventario/parametros-stock/:productoId/:bodegaId — 0 = sin límite. */
export const ParametrosStockEntrada = z
  .object({
    stockMinimo: CantidadNoNegativa,
    stockMaximo: CantidadNoNegativa,
    diasReposicion: z.coerce.number().int('Días enteros').min(0).max(365, 'Máximo 365 días'),
  })
  .refine((d) => Number(d.stockMaximo) === 0 || Number(d.stockMaximo) >= Number(d.stockMinimo), {
    path: ['stockMaximo'],
    message: 'El máximo no puede ser menor que el mínimo (0 = sin máximo)',
  });
export type ParametrosStockEntrada = z.input<typeof ParametrosStockEntrada>;

/** GET /api/v1/inventario/parametros-stock/producto/:id — una fila por bodega física activa. */
export const ParametrosStockProducto = z.object({
  unidadBase: z.object({ codigo: z.string(), decimales: z.number() }),
  bodegas: z.array(
    z.object({
      bodega: BodegaRef.extend({ sucursal: z.string() }),
      stockMinimo: z.string(),
      stockMaximo: z.string(),
      diasReposicion: z.number(),
      disponible: z.string(),
      fisico: z.string(),
    }),
  ),
});
export type ParametrosStockProducto = z.infer<typeof ParametrosStockProducto>;

export const NivelStock = z.enum(['AGOTADO', 'BAJO_MINIMO', 'REORDEN', 'SOBRE_MAXIMO', 'NORMAL', 'SIN_PARAMETROS']);
export type NivelStock = z.infer<typeof NivelStock>;

export const NOMBRES_NIVEL_STOCK: Readonly<Record<NivelStock, string>> = {
  AGOTADO: 'Agotado',
  BAJO_MINIMO: 'Bajo el mínimo',
  REORDEN: 'Punto de reorden',
  SOBRE_MAXIMO: 'Sobre el máximo',
  NORMAL: 'Normal',
  SIN_PARAMETROS: 'Sin parámetros',
};

const ProductoStockRef = z.object({ id: z.uuid(), sku: z.string(), nombre: z.string(), unidadBase: z.string() });

export const AlertaStock = z.object({
  producto: ProductoStockRef,
  bodega: BodegaRef,
  nivel: NivelStock,
  disponible: z.string(),
  fisico: z.string(),
  stockMinimo: z.string(),
  stockMaximo: z.string(),
});
export type AlertaStock = z.infer<typeof AlertaStock>;

/** GET /api/v1/inventario/alertas-stock — conteos y lo más urgente (campana del header). */
export const ResumenAlertasStock = z.object({
  agotados: z.number(),
  bajoMinimo: z.number(),
  reorden: z.number(),
  sobreMaximo: z.number(),
  elementos: z.array(AlertaStock),
});
export type ResumenAlertasStock = z.infer<typeof ResumenAlertasStock>;

export const FiltroSugerencias = z.object({
  bodegaId: z.uuid().optional(),
  categoriaId: z.uuid().optional(),
  q: z.string().trim().max(100).optional(),
  /** Incluye productos sobre el máximo (exceso de inventario). */
  conExceso: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});
export type FiltroSugerencias = z.input<typeof FiltroSugerencias>;

export const SugerenciaCompra = z.object({
  producto: ProductoStockRef.extend({ marca: z.string().nullable(), categoria: z.string() }),
  bodega: BodegaRef,
  nivel: NivelStock,
  disponible: z.string(),
  fisico: z.string(),
  porRecibir: z.string(),
  stockMinimo: z.string(),
  stockMaximo: z.string(),
  diasReposicion: z.number(),
  /** Salidas por venta y merma de los últimos 90 días ÷ 90. */
  consumoDiario: z.string(),
  coberturaDias: z.string().nullable(),
  puntoReorden: z.string(),
  /** Unidad base, redondeado al empaque de compra; null para excesos. */
  sugeridoBase: z.string().nullable(),
  sugeridoEmpaques: z.object({ cantidad: z.string(), codigo: z.string(), factor: z.string() }).nullable(),
  /** Solo con campo:ver_costos: sugerido × último costo (o CPP). */
  costoEstimado: z.string().nullable().optional(),
});
export type SugerenciaCompra = z.infer<typeof SugerenciaCompra>;

/** GET /api/v1/inventario/sugerencias-compra */
export const ResultadoSugerencias = z.object({
  elementos: z.array(SugerenciaCompra),
  /** Días de historia usados para el consumo diario. */
  diasHistoria: z.number(),
  totalEstimado: z.string().optional(),
});
export type ResultadoSugerencias = z.infer<typeof ResultadoSugerencias>;

// — Merma de corte y apertura de empaques (CB-05, RF-06) —

export const OrigenMerma = z.enum(['CORTE', 'APERTURA_EMPAQUE']);
export type OrigenMerma = z.infer<typeof OrigenMerma>;

/** POST /api/v1/inventario/mermas — se aplica de inmediato mientras no supere el tope del mes. */
export const NuevaMerma = z
  .object({
    bodegaId: uuid('Seleccione la bodega'),
    productoId: uuid('Seleccione el producto'),
    origen: OrigenMerma,
    /** Merma en unidad base; en una apertura puede ser 0 (solo constancia). */
    cantidad: CantidadNoNegativa,
    presentacionAbiertaId: z.uuid().optional(),
    empaquesAbiertos: z.coerce.number().int().min(1).max(10_000).optional(),
    observacion: z.string().trim().max(300).optional(),
  })
  .superRefine((d, ctx) => {
    if (d.origen === 'APERTURA_EMPAQUE' && !d.presentacionAbiertaId) ctx.addIssue({ code: 'custom', path: ['presentacionAbiertaId'], message: 'Elija el empaque que se abrió' });
    if (d.origen === 'APERTURA_EMPAQUE' && !d.empaquesAbiertos) ctx.addIssue({ code: 'custom', path: ['empaquesAbiertos'], message: 'Indique cuántos empaques se abrieron' });
    if (d.origen === 'CORTE' && !(Number(d.cantidad) > 0)) ctx.addIssue({ code: 'custom', path: ['cantidad'], message: 'Indique la merma de corte' });
  });
export type NuevaMerma = z.input<typeof NuevaMerma>;
export type NuevaMermaValidada = z.output<typeof NuevaMerma>;

export const ResultadoMerma = z.object({
  /** Documento del Kardex (null si fue una apertura sin merma). */
  ajuste: z.object({ id: z.uuid(), numero: z.string() }).nullable(),
  /** Merma acumulada del mes sobre las salidas, en %. */
  porcentajeMes: z.string().nullable(),
  topePct: z.string(),
});
export type ResultadoMerma = z.infer<typeof ResultadoMerma>;

export const FiltroControlMermas = z.object({
  periodo: z.coerce.number().int().min(202001).max(209912).optional(),
  soloExcedidas: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});
export type FiltroControlMermas = z.input<typeof FiltroControlMermas>;

/** GET /api/v1/inventario/mermas — control mensual por SKU para auditoría. */
export const ControlMermas = z.object({
  periodo: z.number(),
  elementos: z.array(
    z.object({
      producto: ProductoStockRef,
      categoria: z.object({ nombre: z.string(), topeMermaPct: z.string() }),
      salidas: z.string(),
      merma: z.string(),
      porcentaje: z.string(),
      umbralSuperado: z.boolean(),
    }),
  ),
});
export type ControlMermas = z.infer<typeof ControlMermas>;

// — Trazabilidad por número de serie (RF-09) —

export const EstadoSerie = z.enum(['EN_STOCK', 'VENDIDA', 'EN_CUSTODIA', 'ENTREGADA', 'DEVUELTA', 'EN_GARANTIA', 'DADA_DE_BAJA']);
export type EstadoSerie = z.infer<typeof EstadoSerie>;

export const NOMBRES_ESTADO_SERIE: Readonly<Record<EstadoSerie, string>> = {
  EN_STOCK: 'En inventario',
  VENDIDA: 'Vendida',
  EN_CUSTODIA: 'Vendida en custodia',
  ENTREGADA: 'Entregada',
  DEVUELTA: 'Devuelta',
  EN_GARANTIA: 'En garantía',
  DADA_DE_BAJA: 'Dada de baja',
};

export const FiltroSeries = z
  .object({
    q: z.string().trim().max(80).optional(),
    productoId: z.uuid().optional(),
    estado: EstadoSerie.optional(),
  })
  .refine((f) => Boolean(f.q || f.productoId), { message: 'Busque por número de serie o producto' });
export type FiltroSeries = z.input<typeof FiltroSeries>;

export const SerieResumen = z.object({
  id: z.uuid(),
  numero: z.string(),
  producto: z.object({ id: z.uuid(), sku: z.string(), nombre: z.string(), garantiaDias: z.number() }),
  estado: EstadoSerie,
  bodega: BodegaRef.nullable(),
  garantiaHasta: z.string().nullable(),
});
export type SerieResumen = z.infer<typeof SerieResumen>;

/** GET /api/v1/inventario/series */
export const ListaSeries = z.object({ elementos: z.array(SerieResumen), hayMas: z.boolean() });
export type ListaSeries = z.infer<typeof ListaSeries>;

/** GET /api/v1/inventario/series/:id — certificado de trazabilidad. */
export const CertificadoSerie = SerieResumen.extend({
  marca: z.string().nullable(),
  referenciaFabricante: z.string().nullable(),
  sucursal: z.object({ nombre: z.string(), direccion: z.string().nullable(), ciudad: z.string().nullable(), telefono: z.string().nullable() }).nullable(),
  movimientos: z.array(
    z.object({
      fecha: z.string(),
      estadoAnterior: EstadoSerie.nullable(),
      estadoNuevo: EstadoSerie,
      bodega: BodegaRef.nullable(),
      documento: z.object({ tipo: z.string(), id: z.uuid(), numero: z.string() }),
      usuario: z.string(),
    }),
  ),
  emitidoEn: z.string(),
});
export type CertificadoSerie = z.infer<typeof CertificadoSerie>;