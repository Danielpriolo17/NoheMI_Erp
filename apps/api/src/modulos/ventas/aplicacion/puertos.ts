import type {
    CondicionesClienteValidadas, CuentaAbierta, EdicionAutorizadoValidado, EdicionClienteValidada, EdicionListaPrecioValidada, EdicionObraValidada,
  FiltroClientesValidado, FiltroPreciosLista, HistorialPrecio, ListaPrecioResumen, NuevaEscalaValidada, NuevaListaPrecioValidada, NuevaObraValidada,
  NuevoAutorizadoValidado, ObraCliente, OpcionesClientes, PersonaAutorizada, RegimenTributario, SegmentoCliente, TipoIdentificacion,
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
  /** Lista asignada al cliente, para aplicarla al identificarlo. */
  listaDeCliente(clienteId: string): Promise<{ listaPrecioId: string; razonSocial: string; activo: boolean } | null>;
  /** Clientes activos que tienen asignada la lista. */
  clientesConLista(listaId: string): Promise<number>;
}

export const PRECIOS = Symbol('PRECIOS');

// — Clientes (RF-12) —

export interface DatosTerceroCliente {
  readonly tipoIdentificacion: TipoIdentificacion;
  readonly numeroIdentificacion: string;
  readonly dv: string | null;
  readonly razonSocial: string;
  readonly email: string | null;
  readonly telefono: string | null;
  readonly direccion: string | null;
  readonly ciudad: string | null;
  readonly regimen: RegimenTributario | null;
  readonly responsabilidadesFiscales: readonly string[];
}

/** Lo necesario para decidir permisos, crédito y transiciones sobre un cliente. */
export interface ClienteRef {
  readonly id: string;
  readonly razonSocial: string;
  readonly identificacion: string;
  readonly vendedorId: string | null;
  readonly creadoPorId: string;
  readonly activo: boolean;
  readonly segmento: SegmentoCliente;
  readonly listaPrecioId: string;
  readonly cupo: string;
  readonly plazoDias: number;
  readonly diasGracia: number;
  readonly bloqueoMotivo: string | null;
}

/** Cartera pendiente del cliente a una fecha (facturas a crédito con saldo). */
export interface CarteraCliente {
  readonly utilizado: string;
  readonly vencido: { readonly facturas: number; readonly saldo: string; readonly diasMoraMax: number };
}

export interface FilaClienteBruta {
  readonly id: string;
  readonly tipoIdentificacion: TipoIdentificacion;
  readonly numeroIdentificacion: string;
  readonly dv: string | null;
  readonly razonSocial: string;
  readonly ciudad: string | null;
  readonly telefono: string | null;
  readonly email: string | null;
  readonly segmento: SegmentoCliente;
  readonly lista: { readonly id: string; readonly nombre: string };
  readonly cupo: string;
  readonly plazoDias: number;
  readonly diasGracia: number;
  readonly bloqueoMotivo: string | null;
  readonly activo: boolean;
  readonly cartera: CarteraCliente;
}

export interface DetalleClienteBruto extends FilaClienteBruta {
  readonly direccion: string | null;
  readonly regimen: RegimenTributario | null;
  readonly responsabilidadesFiscales: readonly string[];
  readonly vendedor: { readonly id: string; readonly nombre: string } | null;
  readonly creadoPorId: string;
  readonly creadoPor: string;
  readonly creadoEn: string;
  readonly esProveedor: boolean;
  readonly bloqueo: { readonly motivo: string; readonly en: string; readonly por: string } | null;
  readonly obras: readonly ObraCliente[];
  readonly autorizados: readonly PersonaAutorizada[];
}

export interface ClientesRepositorio {
  terceroPorIdentificacion(tipo: TipoIdentificacion, numero: string): Promise<{ id: string; razonSocial: string; clienteId: string | null } | null>;
  crear(d: { terceroId: string | null; tercero: DatosTerceroCliente; condiciones: CondicionesClienteValidadas; creadoPorId: string }): Promise<{ id: string }>;
  referencia(id: string): Promise<ClienteRef | null>;
  /** Devuelve los datos anteriores para la bitácora; null si no existe. */
  actualizarContacto(id: string, d: EdicionClienteValidada): Promise<Record<string, unknown> | null>;
  actualizarCondiciones(id: string, c: CondicionesClienteValidadas): Promise<void>;
  bloquear(id: string, motivo: string, usuarioId: string): Promise<void>;
  desbloquear(id: string): Promise<void>;
  /** `hoy` (AAAA-MM-DD, zona del negocio) fija los días de mora. */
  listar(f: FiltroClientesValidado, hoy: string, limite: number): Promise<FilaClienteBruta[]>;
  detalle(id: string, hoy: string): Promise<DetalleClienteBruto | null>;
  cartera(id: string, hoy: string): Promise<CarteraCliente>;
  cuentasAbiertas(id: string, hoy: string): Promise<CuentaAbierta[]>;
  /** Unidades pendientes por entregar en custodia (RF-15). */
  pendienteCustodia(id: string): Promise<string>;
  opciones(): Promise<Omit<OpcionesClientes, 'fijaCondiciones'>>;
  listaActiva(id: string): Promise<boolean>;
  esVendedorActivo(usuarioId: string): Promise<boolean>;
  existeZona(id: string): Promise<boolean>;
  crearObra(clienteId: string, d: NuevaObraValidada): Promise<Result<{ id: string }, DomainError>>;
  /** Devuelve la obra anterior; null si no es de este cliente. */
  editarObra(clienteId: string, obraId: string, d: EdicionObraValidada): Promise<Result<ObraCliente | null, DomainError>>;
  /** Si la persona estuvo autorizada antes (inactiva), se reactiva con los datos nuevos. */
  crearAutorizado(clienteId: string, d: NuevoAutorizadoValidado): Promise<Result<{ id: string; reactivado: boolean }, DomainError>>;
  editarAutorizado(clienteId: string, id: string, d: EdicionAutorizadoValidado): Promise<Result<PersonaAutorizada | null, DomainError>>;
}

export const CLIENTES = Symbol('CLIENTES');

