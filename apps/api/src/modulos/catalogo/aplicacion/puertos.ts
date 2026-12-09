import type {
  EstadoProducto, EstadoRegistro, FiltroProductos, Impuesto, Marca, NuevaCategoriaValidada, ProductoDetalle, ProductoResumen, UnidadMedida,
} from '@nohemi/contracts';
import type { z } from 'zod';
import type { PlanPresentaciones, PresentacionActual, PresentacionEntradaNormalizada } from '../dominio/catalogo';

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
  crear(sku: string, unidadBaseId: string, d: DatosProducto, presentaciones: readonly PresentacionEntradaNormalizada[]): Promise<{ id: string }>;
  presentacionesActuales(productoId: string): Promise<PresentacionActual[]>;
  /** Aplica todo en una transacción; 'conflicto' si `version` ya no es la vigente. */
  guardarEdicion(
    id: string,
    version: number,
    d: DatosProducto & { readonly estado: EstadoProducto },
    presentaciones: readonly PresentacionEntradaNormalizada[],
    plan: PlanPresentaciones,
  ): Promise<'ok' | 'conflicto'>;
}

export const MAESTROS = Symbol('MAESTROS');
export const PRODUCTOS = Symbol('PRODUCTOS');