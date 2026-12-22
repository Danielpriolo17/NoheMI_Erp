import type {
  EdicionListaPrecioValidada, FiltroPreciosLista, HistorialPrecio, ListaPrecioResumen, NuevaEscalaValidada, NuevaListaPrecioValidada,
} from '@nohemi/contracts';
import type { DomainError, Result } from '@nohemi/domain-core';
import type { Escala, FilaMasiva } from '../dominio/precios';

export type OrigenPrecio = 'MANUAL' | 'AJUSTE_PORCENTAJE' | 'COPIA_LISTA' | 'POR_MARGEN';

export interface ListaRef {
  readonly id: string;
  readonly codigo: string;
  readonly nombre: string;
  readonly activa: boolean;
  readonly predeterminada: boolean;
}

/** Presentación de venta con lo necesario para validar un precio contra el margen mínimo. */
export interface PresentacionVenta {
  readonly productoUnidadId: string;
  readonly productoId: string;
  readonly sku: string;
  readonly nombre: string;
  readonly unidad: string;
  readonly factor: string;
  /** Activa, de venta y de un producto activo. */
  readonly vendible: boolean;
  readonly ivaPct: string;
  /** CPP por unidad base (en un kit, la suma de sus componentes). */
  readonly cpp: string;
  readonly margenMinimoPct: string;
}

export interface FilaPrecioBruta {
  readonly producto: { id: string; sku: string; nombre: string; categoria: string; esKit: boolean; ivaPct: string; margenMinimoPct: string; cpp: string };
  readonly presentaciones: readonly {
    productoUnidadId: string;
    unidad: string;
    factor: string;
    predeterminada: boolean;
    precio: string | null;
    referencia: string | null;
    actualizadoEn: string | null;
  }[];
}

export type FilaMasivaDetallada = FilaMasiva & { readonly sku: string; readonly nombre: string; readonly unidad: string };

export interface DatosLiquidacion {
  readonly presentacion: PresentacionVenta;
  /** Precio de la lista pedida; null si no lo tiene. */
  readonly precioLista: string | null;
  /** Precio en la lista predeterminada (respaldo). */
  readonly precioReferencia: string | null;
  /** Categoría del producto y sus ancestros, de la más cercana a la raíz. */
  readonly categorias: readonly string[];
}

export interface PreciosRepositorio {
  listas(incluirInactivas: boolean): Promise<ListaPrecioResumen[]>;
  lista(id: string): Promise<ListaRef | null>;
  predeterminada(): Promise<ListaRef | null>;
  crearLista(d: NuevaListaPrecioValidada): Promise<Result<{ id: string }, DomainError>>;
  editarLista(id: string, d: EdicionListaPrecioValidada): Promise<Result<void, DomainError>>;
  hacerPredeterminada(id: string): Promise<void>;
  precios(listaId: string, f: FiltroPreciosLista & { pagina: number }, porPagina: number): Promise<{ filas: FilaPrecioBruta[]; total: number }>;
  presentaciones(ids: readonly string[]): Promise<Map<string, PresentacionVenta>>;
  /** Guarda en una transacción y deja cada cambio en el historial; devuelve cuántos cambiaron. */
  guardarPrecios(listaId: string, cambios: readonly { productoUnidadId: string; precio: string | null }[], origen: OrigenPrecio, usuarioId: string): Promise<number>;
  candidatosMasivos(listaId: string, categoriaId: string | null, origenId: string | null): Promise<FilaMasivaDetallada[]>;
  historial(listaId: string, productoUnidadId: string): Promise<HistorialPrecio>;
  escalas(listaId: string): Promise<(Escala & { id: string; producto: { id: string; sku: string; nombre: string; unidadBase: string } | null; categoria: { id: string; nombre: string; padreId: string | null } | null })[]>;
  categoriasArbol(): Promise<{ id: string; nombre: string; padreId: string | null }[]>;
  existeProductoActivo(id: string): Promise<boolean>;
  existeCategoriaActiva(id: string): Promise<boolean>;
  crearEscala(listaId: string, d: NuevaEscalaValidada): Promise<Result<{ id: string }, DomainError>>;
  eliminarEscala(listaId: string, escalaId: string): Promise<boolean>;
  datosLiquidacion(listaId: string, predeterminadaId: string, productoUnidadIds: readonly string[]): Promise<Map<string, DatosLiquidacion>>;
  /** Valor crudo del parámetro ventas.descuento_libre_pct. */
  descuentoLibre(): Promise<unknown>;
}

export const PRECIOS = Symbol('PRECIOS');