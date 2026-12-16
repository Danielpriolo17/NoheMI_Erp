import type { DomainError, Result } from '@nohemi/domain-core';
import type {
  EdicionProveedorValidada, LineaSugerida, OcDetalle, OcResumen, ProveedorDetalle, ProveedorResumen, RegimenTributario, TipoIdentificacion,
} from '@nohemi/contracts';
import type { EstadoOc } from '../dominio/orden-compra';

// — Proveedores —

export interface DatosTerceroPersistible {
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

export interface CondicionesPersistibles {
  readonly plazoDias: number;
  readonly tiempoEntregaDias: number;
  readonly descuentoPactadoPct: string;
  readonly prontoPagoPct: string;
  readonly prontoPagoDias: number;
}

export interface TerceroExistente {
  readonly id: string;
  readonly razonSocial: string;
  readonly proveedorId: string | null;
}

export interface ProveedoresRepositorio {
  terceroPorIdentificacion(tipo: TipoIdentificacion, numero: string): Promise<TerceroExistente | null>;
  /** Crea el proveedor; si el tercero ya existe (p. ej. es cliente) lo reutiliza y actualiza su contacto. */
  crear(d: { terceroId: string | null; tercero: DatosTerceroPersistible; condiciones: CondicionesPersistibles; creadoPorId: string }): Promise<{ id: string }>;
  /** Devuelve los valores anteriores para la auditoría, o null si no existe. */
  actualizar(id: string, d: EdicionProveedorValidada): Promise<Record<string, unknown> | null>;
  ordenesAbiertas(id: string): Promise<number>;
  listar(f: { q?: string | undefined; estado: 'ACTIVO' | 'INACTIVO' | 'TODOS' }, limite: number): Promise<ProveedorResumen[]>;
  detalle(id: string): Promise<ProveedorDetalle | null>;
}

// — Órdenes de compra —

export interface ProductoParaOc {
  readonly sku: string;
  readonly estado: string;
  readonly esKit: boolean;
  readonly decimales: number;
  readonly impuesto: { readonly id: string; readonly tarifaPct: string } | null;
  /** presentacionId → empaque */
  readonly presentaciones: ReadonlyMap<string, { readonly factor: string; readonly codigo: string; readonly esCompra: boolean; readonly activa: boolean }>;
}

export interface ContextoOc {
  readonly proveedor: { readonly estado: string; readonly tiempoEntregaDias: number } | null;
  readonly bodega: { readonly sucursalId: string; readonly codigo: string; readonly esVirtual: boolean; readonly activa: boolean; readonly permiteRecepcion: boolean } | null;
  readonly productos: ReadonlyMap<string, ProductoParaOc>;
}

export interface LineaOcPersistible {
  readonly productoId: string;
  readonly presentacionId: string;
  readonly cantidad: string;
  readonly cantidadBase: string;
  readonly costoUnitario: string;
  readonly descuentoPct: string;
  readonly impuestoId: string | null;
}

export interface OcPersistible {
  readonly proveedorId: string;
  readonly bodegaId: string;
  readonly sucursalId: string;
  readonly fecha: string;
  readonly fechaEsperada: string | null;
  readonly observaciones: string | null;
  readonly subtotal: string;
  readonly impuestos: string;
  readonly total: string;
  /** Quien elabora (o edita por última vez) el borrador: no podrá aprobarlo. */
  readonly elaboradaPorId: string;
  readonly lineas: readonly LineaOcPersistible[];
}

export interface CabeceraOc {
  readonly id: string;
  readonly numero: string;
  readonly estado: EstadoOc;
  readonly creadaPorId: string;
  readonly sucursalId: string;
  readonly observaciones: string | null;
  readonly recepciones: number;
}

/** Lo que ve cualquier rol con compras:leer; el caso de uso oculta lo que la vista ciega no debe ver. */
export type FilaOcResumen = Required<Omit<OcResumen, 'avancePct' | 'total'>> & { readonly avancePct: string; readonly total: string; readonly sucursalId: string };
export type FilaOcDetalle = Omit<OcDetalle, 'ciega'> & { readonly sucursalId: string };

export interface FiltroOcPersistencia {
  readonly q?: string | undefined;
  readonly estados?: readonly EstadoOc[] | undefined;
  readonly proveedorId?: string | undefined;
  readonly bodegaId?: string | undefined;
  /** null = todas las sucursales. */
  readonly sucursales: readonly string[] | null;
}

export interface OrdenesCompraRepositorio {
  contexto(proveedorId: string, bodegaId: string, productoIds: readonly string[]): Promise<ContextoOc>;
  crear(d: OcPersistible): Promise<{ id: string; numero: string }>;
  reemplazar(id: string, d: OcPersistible): Promise<Result<void, DomainError>>;
  cabecera(id: string): Promise<CabeceraOc | null>;
  aprobar(id: string, usuarioId: string, ahora: Date): Promise<Result<void, DomainError>>;
  cambiarEstado(id: string, estado: 'ANULADA' | 'CERRADA', observaciones: string): Promise<Result<void, DomainError>>;
  listar(f: FiltroOcPersistencia, limite: number): Promise<FilaOcResumen[]>;
  detalle(id: string): Promise<FilaOcDetalle | null>;
  lineasSugeridas(proveedorId: string | null, productoIds: readonly string[]): Promise<LineaSugerida[]>;
}

export const PROVEEDORES = Symbol('PROVEEDORES');
export const ORDENES_COMPRA = Symbol('ORDENES_COMPRA');