import { z } from 'zod';
import { EstadoRegistro } from './fiscal';

// — Códigos de barras (RF-05) —

export type TipoCodigoBarras = 'EAN13' | 'EAN8' | 'UPCA' | 'GTIN14' | 'INTERNO';

/** Dígito de control GS1 (módulo 10, pesos 3-1 desde la derecha) de los dígitos sin el último. */
export function digitoControlGtin(sinControl: string): number {
  let suma = 0;
  for (let i = 0; i < sinControl.length; i++) {
    const digito = Number(sinControl[sinControl.length - 1 - i]);
    suma += digito * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (suma % 10)) % 10;
}

const LONGITUDES_GTIN: Readonly<Record<number, TipoCodigoBarras>> = { 8: 'EAN8', 12: 'UPCA', 13: 'EAN13', 14: 'GTIN14' };

/** Numéricos de 8, 12, 13 o 14 dígitos son GTIN (EAN/UPC); el resto, códigos internos. */
export function tipoCodigoBarras(codigo: string): TipoCodigoBarras {
  return /^\d+$/.test(codigo) ? (LONGITUDES_GTIN[codigo.length] ?? 'INTERNO') : 'INTERNO';
}

export function codigoBarrasValido(codigo: string): boolean {
  if (tipoCodigoBarras(codigo) === 'INTERNO') return true;
  return digitoControlGtin(codigo.slice(0, -1)) === Number(codigo.slice(-1));
}

export const CodigoBarras = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9._-]{3,40}$/, 'De 3 a 40 letras, números, puntos o guiones')
  .refine(codigoBarrasValido, 'Dígito de verificación inválido (EAN/UPC): revise el código');

// — Valores comunes —

export const Sku = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9._-]{1,39}$/, 'De 2 a 40 letras, números, puntos o guiones');

/** Decimal positivo como texto (precisión exacta: 1 ROLLO = 100 M). */
export const Factor = z
  .string()
  .trim()
  .regex(/^\d{1,12}(\.\d{1,6})?$/, 'Número con hasta 6 decimales (use punto)')
  .refine((v) => Number(v) > 0, 'Debe ser mayor que cero');

const Porcentaje = z
  .string()
  .trim()
  .regex(/^\d{1,3}(\.\d{1,2})?$/, 'Porcentaje con hasta 2 decimales')
  .refine((v) => Number(v) <= 100, 'Máximo 100 %');

const Medida = z
  .string()
  .trim()
  .regex(/^\d{1,12}(\.\d{1,6})?$/, 'Número con hasta 6 decimales (use punto)');

/** Cantidad de un componente por cada kit, en la unidad base del componente. */
export const CantidadComponente = z
  .string()
  .trim()
  .regex(/^\d{1,10}(\.\d{1,4})?$/, 'Cantidad con hasta 4 decimales (use punto)')
  .refine((v) => Number(v) > 0, 'Debe ser mayor que cero');

export const EstadoProducto = z.enum(['ACTIVO', 'INACTIVO', 'DESCONTINUADO']);
export type EstadoProducto = z.infer<typeof EstadoProducto>;

// — Maestros —

export const Marca = z.object({ id: z.uuid(), nombre: z.string(), estado: EstadoRegistro, productos: z.number() });
export type Marca = z.infer<typeof Marca>;

export const NuevaMarca = z.object({ nombre: z.string().trim().min(2, 'Mínimo 2 caracteres').max(80) });
export type NuevaMarca = z.infer<typeof NuevaMarca>;
export const EdicionMarca = NuevaMarca.extend({ estado: EstadoRegistro });
export type EdicionMarca = z.infer<typeof EdicionMarca>;

/** Profundidad máxima del árbol: categoría › subcategoría › línea. */
export const NIVELES_CATEGORIA = 3;

export const Categoria = z.object({
  id: z.uuid(),
  codigo: z.string(),
  nombre: z.string(),
  padreId: z.uuid().nullable(),
  /** "Eléctricos › Cables › Encauchetados" */
  ruta: z.string(),
  nivel: z.number(),
  topeMermaPct: z.string(),
  margenMinimoPct: z.string(),
  toleranciaConteoPct: z.string(),
  estado: EstadoRegistro,
  productos: z.number(),
});
export type Categoria = z.infer<typeof Categoria>;

const DatosCategoria = z.object({
  nombre: z.string().trim().min(2, 'Mínimo 2 caracteres').max(120),
  padreId: z.uuid().nullable().default(null),
  /** CB-05: merma de corte permitida (0 = la categoría no admite merma). */
  topeMermaPct: Porcentaje.default('0'),
  /** RF-08/RF-12: alerta si un nuevo costo deja el margen por debajo. */
  margenMinimoPct: Porcentaje.default('0'),
  /** RF-11: diferencia de conteo que dispara reconteo. */
  toleranciaConteoPct: Porcentaje.default('0'),
});
export const NuevaCategoria = DatosCategoria.extend({
  codigo: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{2,20}$/, 'De 2 a 20 letras, números o guiones'),
});
export type NuevaCategoria = z.input<typeof NuevaCategoria>;
export type NuevaCategoriaValidada = z.output<typeof NuevaCategoria>;
export const EdicionCategoria = DatosCategoria.extend({ estado: EstadoRegistro });
export type EdicionCategoria = z.input<typeof EdicionCategoria>;
export type EdicionCategoriaValidada = z.output<typeof EdicionCategoria>;

export const UnidadMedida = z.object({ id: z.uuid(), codigo: z.string(), nombre: z.string(), decimales: z.number() });
export type UnidadMedida = z.infer<typeof UnidadMedida>;

export const NuevaUnidad = z.object({
  codigo: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{1,10}$/, 'De 1 a 10 letras o números'),
  nombre: z.string().trim().min(2).max(40),
  decimales: z.coerce.number().int().min(0).max(4),
});
export type NuevaUnidad = z.input<typeof NuevaUnidad>;

export const Impuesto = z.object({ id: z.uuid(), codigo: z.string(), nombre: z.string(), tarifaPct: z.string() });
export type Impuesto = z.infer<typeof Impuesto>;

export const MaestrosCatalogo = z.object({
  marcas: z.array(Marca),
  categorias: z.array(Categoria),
  unidades: z.array(UnidadMedida),
  impuestos: z.array(Impuesto),
});
export type MaestrosCatalogo = z.infer<typeof MaestrosCatalogo>;

// — Producto (RF-05) y presentaciones (RF-06) —

export const MAX_ATRIBUTOS = 30;

/** Especificaciones técnicas: { "Calibre": "12 AWG", "Diámetro": "1/2 pulg" }. */
export const Atributos = z
  .record(z.string().trim().min(1, 'Nombre vacío').max(40, 'Máximo 40 caracteres'), z.string().trim().min(1, 'Valor vacío').max(80, 'Máximo 80 caracteres'))
  .refine((a) => Object.keys(a).length <= MAX_ATRIBUTOS, `Máximo ${MAX_ATRIBUTOS} atributos`);

export const PresentacionEntrada = z.object({
  /** Presente si la presentación ya existe. */
  id: z.uuid().optional(),
  unidadId: z.uuid({ error: 'Seleccione la unidad' }),
  /** Cuántas unidades base contiene: 1 ROLLO = 100 M ⇒ "100". */
  factor: Factor,
  esCompra: z.boolean(),
  esVenta: z.boolean(),
  predeterminadaVenta: z.boolean(),
  estado: EstadoRegistro.default('ACTIVO'),
  codigos: z.array(CodigoBarras).max(20, 'Máximo 20 códigos por presentación').default([]),
});
export type PresentacionEntrada = z.input<typeof PresentacionEntrada>;

/** RF-07 · Componente de un kit: el kit no tiene existencias propias, descuenta las de sus componentes. */
export const ComponenteKitEntrada = z.object({
  productoId: z.uuid({ error: 'Seleccione el componente' }),
  cantidad: CantidadComponente,
});
export type ComponenteKitEntrada = z.input<typeof ComponenteKitEntrada>;

export const MIN_COMPONENTES_KIT = 2;
export const MAX_COMPONENTES_KIT = 30;

const DatosProducto = z.object({
  nombre: z.string().trim().min(3, 'Mínimo 3 caracteres').max(200),
  descripcion: z.string().trim().max(2000).nullable().default(null),
  referenciaFabricante: z.string().trim().max(80).nullable().default(null),
  marcaId: z.uuid().nullable().default(null),
  categoriaId: z.uuid({ error: 'Seleccione la categoría' }),
  impuestoId: z.uuid({ error: 'Seleccione el impuesto' }),
  atributos: Atributos.default({}),
  controlaSerie: z.boolean().default(false),
  garantiaDias: z.coerce.number().int().min(0).max(3650).default(0),
  pesoKgBase: Medida.default('0'),
  volumenM3Base: Medida.default('0'),
  presentaciones: z.array(PresentacionEntrada).min(1).max(15, 'Máximo 15 presentaciones'),
  /** Solo para kits (RF-07). */
  componentes: z.array(ComponenteKitEntrada).max(MAX_COMPONENTES_KIT, `Máximo ${MAX_COMPONENTES_KIT} componentes`).default([]),
});

/**
 * Reglas de los kits. `esKit` = null en la edición: el servidor conoce si el producto es kit
 * y aplica allí el resto de reglas.
 */
function reglasKit(
  d: { componentes: z.output<typeof ComponenteKitEntrada>[]; controlaSerie: boolean; presentaciones: z.output<typeof PresentacionEntrada>[] },
  esKit: boolean | null,
  ctx: z.RefinementCtx,
) {
  const vistos = new Set<string>();
  d.componentes.forEach((c, i) => {
    if (vistos.has(c.productoId)) ctx.addIssue({ code: 'custom', path: ['componentes', i, 'productoId'], message: 'Componente repetido: sume las cantidades' });
    vistos.add(c.productoId);
  });
  if (esKit === false && d.componentes.length > 0) ctx.addIssue({ code: 'custom', path: ['componentes'], message: 'Solo un kit tiene componentes' });
  if (esKit !== true) return;
  if (d.componentes.length < MIN_COMPONENTES_KIT) {
    ctx.addIssue({ code: 'custom', path: ['componentes'], message: `Un kit agrupa al menos ${MIN_COMPONENTES_KIT} productos distintos` });
  }
  if (d.controlaSerie) ctx.addIssue({ code: 'custom', path: ['controlaSerie'], message: 'Un kit no controla serie: la controlan sus componentes' });
  d.presentaciones.forEach((p, i) => {
    if (p.esCompra) ctx.addIssue({ code: 'custom', path: ['presentaciones', i, 'esCompra'], message: 'Un kit no se compra: se compran sus componentes' });
  });
}

/** Reglas de las presentaciones, comunes a alta y edición. */
function reglasPresentaciones(d: { presentaciones: z.output<typeof PresentacionEntrada>[] }, unidadBaseId: string | null, ctx: z.RefinementCtx) {
  const unidades = new Set<string>();
  const codigos = new Set<string>();
  d.presentaciones.forEach((p, i) => {
    if (unidades.has(p.unidadId)) ctx.addIssue({ code: 'custom', path: ['presentaciones', i, 'unidadId'], message: 'Unidad repetida' });
    unidades.add(p.unidadId);
    p.codigos.forEach((c, j) => {
      if (codigos.has(c)) ctx.addIssue({ code: 'custom', path: ['presentaciones', i, 'codigos', j], message: `Código ${c} repetido` });
      codigos.add(c);
    });
    if (unidadBaseId && p.unidadId === unidadBaseId && Number(p.factor) !== 1) {
      ctx.addIssue({ code: 'custom', path: ['presentaciones', i, 'factor'], message: 'La unidad base siempre tiene factor 1' });
    }
  });
  if (unidadBaseId && !unidades.has(unidadBaseId)) {
    ctx.addIssue({ code: 'custom', path: ['presentaciones'], message: 'Debe incluir la presentación de la unidad base' });
  }
  const venta = d.presentaciones.filter((p) => p.estado === 'ACTIVO' && p.esVenta);
  if (venta.length === 0) ctx.addIssue({ code: 'custom', path: ['presentaciones'], message: 'Habilite al menos una presentación de venta' });
  if (venta.filter((p) => p.predeterminadaVenta).length !== 1) {
    ctx.addIssue({ code: 'custom', path: ['presentaciones'], message: 'Marque exactamente una presentación de venta como predeterminada' });
  }
  d.presentaciones.forEach((p, i) => {
    if (p.predeterminadaVenta && (!p.esVenta || p.estado !== 'ACTIVO')) {
      ctx.addIssue({ code: 'custom', path: ['presentaciones', i, 'predeterminadaVenta'], message: 'La predeterminada debe ser de venta y estar activa' });
    }
  });
}

/** POST /api/v1/catalogo/productos */
export const NuevoProducto = DatosProducto.extend({
  sku: Sku,
  /** Unidad en la que se lleva el inventario. No cambia después de creado. */
  unidadBaseId: z.uuid({ error: 'Seleccione la unidad base' }),
  /** Kit o combo (RF-07). No cambia después de creado. */
  esKit: z.boolean().default(false),
}).superRefine((d, ctx) => {
  reglasPresentaciones(d, d.unidadBaseId, ctx);
  reglasKit(d, d.esKit, ctx);
});
export type NuevoProducto = z.input<typeof NuevoProducto>;
export type NuevoProductoValidado = z.output<typeof NuevoProducto>;

/** PUT /api/v1/catalogo/productos/:id — SKU y unidad base son inmutables; `version` evita pisar cambios ajenos. */
export const EdicionProducto = DatosProducto.extend({
  version: z.number().int().positive(),
  estado: EstadoProducto,
}).superRefine((d, ctx) => {
  reglasPresentaciones(d, null, ctx);
  reglasKit(d, null, ctx);
});
export type EdicionProducto = z.input<typeof EdicionProducto>;
export type EdicionProductoValidada = z.output<typeof EdicionProducto>;

const RefNombre = z.object({ id: z.uuid(), nombre: z.string() });

export const ProductoResumen = z.object({
  id: z.uuid(),
  sku: z.string(),
  nombre: z.string(),
  referenciaFabricante: z.string().nullable(),
  marca: RefNombre.nullable(),
  categoria: RefNombre.extend({ ruta: z.string() }),
  unidadBase: z.object({ codigo: z.string(), decimales: z.number() }),
  impuesto: z.object({ codigo: z.string(), tarifaPct: z.string() }).nullable(),
  codigoPrincipal: z.string().nullable(),
  esKit: z.boolean(),
  controlaSerie: z.boolean(),
  estado: EstadoProducto,
  /** Se omite si el usuario no tiene la capacidad campo:ver_costos. */
  cpp: z.string().optional(),
});
export type ProductoResumen = z.infer<typeof ProductoResumen>;

export const ResultadoProductos = z.object({ elementos: z.array(ProductoResumen), hayMas: z.boolean() });
export type ResultadoProductos = z.infer<typeof ResultadoProductos>;

export const FiltroProductos = z.object({
  q: z.string().trim().max(100).optional(),
  categoriaId: z.uuid().optional(),
  marcaId: z.uuid().optional(),
  estado: z.enum(['ACTIVO', 'INACTIVO', 'DESCONTINUADO', 'TODOS']).default('ACTIVO'),
  limite: z.coerce.number().int().min(1).max(100).default(50),
  desde: z.coerce.number().int().min(0).max(100_000).default(0),
});
export type FiltroProductos = z.input<typeof FiltroProductos>;

export const Presentacion = z.object({
  id: z.uuid(),
  unidad: UnidadMedida,
  factor: z.string(),
  esCompra: z.boolean(),
  esVenta: z.boolean(),
  predeterminadaVenta: z.boolean(),
  estado: EstadoRegistro,
  esBase: z.boolean(),
  /** Ya usada en documentos: su factor no se puede cambiar. */
  enUso: z.boolean(),
  codigos: z.array(z.object({ codigo: z.string(), tipo: z.enum(['EAN13', 'EAN8', 'UPCA', 'GTIN14', 'INTERNO']) })),
});
export type Presentacion = z.infer<typeof Presentacion>;

/** Referencia corta a otro producto (componentes, sustitutos, kits que lo usan). */
export const ProductoRef = z.object({
  id: z.uuid(),
  sku: z.string(),
  nombre: z.string(),
  estado: EstadoProducto,
  unidadBase: z.object({ codigo: z.string(), decimales: z.number() }),
  codigoPrincipal: z.string().nullable(),
});
export type ProductoRef = z.infer<typeof ProductoRef>;

export const ComponenteKit = z.object({ producto: ProductoRef, cantidad: z.string() });
export type ComponenteKit = z.infer<typeof ComponenteKit>;

export const ProductoDetalle = ProductoResumen.extend({
  descripcion: z.string().nullable(),
  unidadBase: UnidadMedida,
  impuesto: Impuesto.nullable(),
  atributos: z.record(z.string(), z.string()),
  garantiaDias: z.number(),
  pesoKgBase: z.string(),
  volumenM3Base: z.string(),
  presentaciones: z.array(Presentacion),
  /** Composición del kit (vacía si no es kit). */
  componentes: z.array(ComponenteKit),
  /** Kits activos o descontinuados que incluyen este producto. */
  usadoEnKits: z.array(ProductoRef),
  version: z.number(),
  costoUltimo: z.string().optional(),
  creadoEn: z.iso.datetime(),
  actualizadoEn: z.iso.datetime(),
});
export type ProductoDetalle = z.infer<typeof ProductoDetalle>;

/** GET /api/v1/catalogo/codigo/:codigo — lectura de escáner (código de barras o SKU). */
export const LecturaCodigo = z.object({
  producto: ProductoResumen,
  presentacion: z.object({ id: z.uuid(), unidad: z.string(), factor: z.string() }),
});
export type LecturaCodigo = z.infer<typeof LecturaCodigo>;

/** Respuesta de las altas del catálogo (POST productos, marcas, categorías, unidades). */
export const IdCreado = z.object({ id: z.uuid() });
export type IdCreado = z.infer<typeof IdCreado>;

// — RF-07 · Disponibilidad vendible de un kit —

/** GET /api/v1/catalogo/productos/:id/disponibilidad-kit */
export const DisponibilidadKit = z.object({
  bodegas: z.array(
    z.object({
      bodega: z.object({ id: z.uuid(), codigo: z.string(), nombre: z.string(), sucursal: z.string() }),
      /** Kits completos que se pueden vender: los del componente más escaso. */
      disponible: z.string(),
      /** Componente que limita la disponibilidad (null si el kit no tiene componentes). */
      limitante: z.object({ id: z.uuid(), sku: z.string(), nombre: z.string(), disponible: z.string(), bloqueado: z.boolean() }).nullable(),
    }),
  ),
});
export type DisponibilidadKit = z.infer<typeof DisponibilidadKit>;

// — RF-05 · Sustitutos y complementarios —

export const TipoRelacion = z.enum(['SUSTITUTO', 'COMPLEMENTARIO']);
export type TipoRelacion = z.infer<typeof TipoRelacion>;
export const MAX_RELACIONES = 20;

/** POST /api/v1/catalogo/productos/:id/relaciones — los sustitutos son recíprocos; los complementarios, no. */
export const NuevaRelacion = z.object({
  relacionadoId: z.uuid({ error: 'Seleccione el producto' }),
  tipo: TipoRelacion,
});
export type NuevaRelacion = z.infer<typeof NuevaRelacion>;

/** PUT /api/v1/catalogo/productos/:id/relaciones/:tipo/orden — el primero es el que se ofrece primero. */
export const OrdenRelaciones = z.object({
  ids: z.array(z.uuid()).max(MAX_RELACIONES).refine((ids) => new Set(ids).size === ids.length, 'Productos repetidos'),
});
export type OrdenRelaciones = z.infer<typeof OrdenRelaciones>;

/** GET /api/v1/catalogo/productos/:id/relaciones — en orden de prioridad. */
export const RelacionesProducto = z.object({
  sustitutos: z.array(ProductoRef),
  complementarios: z.array(ProductoRef),
});
export type RelacionesProducto = z.infer<typeof RelacionesProducto>;