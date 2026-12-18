import type {
  EstadoProducto, EstadoRegistro, FiltroProductos, Impuesto, Marca, NuevaCategoriaValidada, ProductoDetalle, ProductoRef, ProductoResumen, TipoRelacion,
  UnidadMedida,
} from '@nohemi/contracts';
import type { z } from 'zod';
import type {
  ComponenteSolicitado, ContextoKit, PlanPresentaciones, PresentacionActual, PresentacionEntradaNormalizada, RelacionesActuales,
} from '../dominio/catalogo';

export interface FilaCategoria {
  readonly id: string;
  readonly codigo: string;
  readonly nombre: string;
  readonly padreId: string | null;
  readonly topeMermaPct: string;
  readonly margenMinimoPct: string;
  readonly toleranciaConteoPct: string;
  readonly estado: EstadoRegistro;
  readonly productos: number;
  /** Productos ACTIVOS de la categoría (impiden inactivarla). */
  readonly productosActivos: number;
}

export type DatosCategoria = Omit<NuevaCategoriaValidada, 'codigo'>;

export interface MaestrosRepositorio {
  listarMarcas(): Promise<Marca[]>;
  listarCategorias(): Promise<FilaCategoria[]>;
  listarUnidades(): Promise<UnidadMedida[]>;
  listarImpuestos(): Promise<Impuesto[]>;
  existeMarca(nombre: string, excluirId?: string): Promise<boolean>;
  crearMarca(nombre: string): Promise<{ id: string }>;
  actualizarMarca(id: string, nombre: string, estado: EstadoRegistro): Promise<boolean>;
  existeCategoria(codigo: string): Promise<boolean>;
  crearCategoria(codigo: string, d: DatosCategoria): Promise<{ id: string }>;
  actualizarCategoria(id: string, d: DatosCategoria & { readonly estado: EstadoRegistro }): Promise<void>;
  existeUnidad(codigo: string): Promise<boolean>;
  crearUnidad(d: { codigo: string; nombre: string; decimales: number }): Promise<{ id: string }>;
}

/** Resumen sin la ruta de categoría (la arma la aplicación con el árbol completo). */
export type FilaProducto = Omit<ProductoResumen, 'categoria'> & { readonly categoria: { readonly id: string; readonly nombre: string } };
export type FilaProductoDetalle = Omit<ProductoDetalle, 'categoria'> & { readonly categoria: { readonly id: string; readonly nombre: string } };

export interface DatosProducto {
  readonly nombre: string;
  readonly descripcion: string | null;
  readonly referenciaFabricante: string | null;
  readonly marcaId: string | null;
  readonly categoriaId: string;
  readonly impuestoId: string;
  readonly atributos: Readonly<Record<string, string>>;
  readonly controlaSerie: boolean;
  readonly garantiaDias: number;
  readonly pesoKgBase: string;
  readonly volumenM3Base: string;
}

export interface ContextoValidacion {
  readonly categoria: { readonly activa: boolean } | null;
  readonly marca: { readonly activa: boolean } | null | undefined;
  readonly impuesto: { readonly activo: boolean } | null;
  readonly unidadesExistentes: ReadonlySet<string>;
  readonly codigosAjenos: ReadonlyMap<string, string>;
  readonly codigosComoSkuAjeno: readonly string[];
  readonly skuEsCodigoAjeno: boolean;
}

export interface ProductosRepositorio {
  buscar(filtro: z.output<typeof FiltroProductos>): Promise<{ filas: FilaProducto[]; hayMas: boolean }>;
  /** Código de barras exacto o SKU exacto (este último, en su presentación base). */
  porCodigo(codigo: string): Promise<{ productoId: string; presentacion: { id: string; unidad: string; factor: string } } | null>;
  resumen(id: string): Promise<FilaProducto | null>;
  detalle(id: string): Promise<FilaProductoDetalle | null>;
  existeSku(sku: string): Promise<boolean>;
  contexto(d: {
    readonly categoriaId: string;
    readonly marcaId: string | null;
    readonly impuestoId: string;
    readonly unidadIds: readonly string[];
    readonly codigos: readonly string[];
    readonly sku: string | null;
    readonly productoId: string | null;
  }): Promise<ContextoValidacion>;
  crear(
    sku: string,
    unidadBaseId: string,
    esKit: boolean,
    d: DatosProducto,
    presentaciones: readonly PresentacionEntradaNormalizada[],
    componentes: readonly ComponenteSolicitado[],
  ): Promise<{ id: string }>;
  /** Componentes solicitados y decimales de la unidad base del kit (RF-07). */
  contextoKit(d: { readonly componenteIds: readonly string[]; readonly unidadBaseId: string; readonly kitId: string | null }): Promise<ContextoKit>;
  /** Componentes del kit con sus saldos en las bodegas que facturan. */
  existenciasKit(kitId: string): Promise<{
    componentes: { id: string; sku: string; nombre: string; cantidad: string }[];
    bodegas: { id: string; codigo: string; nombre: string; sucursal: string }[];
    /** clave `${productoId}|${bodegaId}` */
    saldos: Map<string, { disponible: string; bloqueado: boolean }>;
  }>;
  presentacionesActuales(productoId: string): Promise<PresentacionActual[]>;
  /** Aplica todo en una transacción; 'conflicto' si `version` ya no es la vigente. */
  guardarEdicion(
    id: string,
    version: number,
    d: DatosProducto & { readonly estado: EstadoProducto },
    presentaciones: readonly PresentacionEntradaNormalizada[],
    plan: PlanPresentaciones,
    /** null = no es kit: la composición no se toca. */
    componentes: readonly ComponenteSolicitado[] | null,
  ): Promise<'ok' | 'conflicto'>;
}

export interface RelacionesRepositorio {
  /** En orden de prioridad. */
  listar(productoId: string): Promise<{ sustitutos: ProductoRef[]; complementarios: ProductoRef[] }>;
  actuales(productoId: string): Promise<RelacionesActuales>;
  producto(id: string): Promise<{ id: string; sku: string; estado: string } | null>;
  contarSustitutos(productoId: string): Promise<number>;
  /** Los sustitutos se guardan en ambos sentidos. */
  agregar(origenId: string, destinoId: string, tipo: TipoRelacion): Promise<void>;
  /** false si el vínculo no existía. */
  quitar(origenId: string, destinoId: string, tipo: TipoRelacion): Promise<boolean>;
  ordenar(origenId: string, tipo: TipoRelacion, ids: readonly string[]): Promise<void>;
}

export const MAESTROS = Symbol('MAESTROS');
export const PRODUCTOS = Symbol('PRODUCTOS');
export const RELACIONES = Symbol('RELACIONES');