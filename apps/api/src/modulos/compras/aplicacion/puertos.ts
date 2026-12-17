import type { DomainError, Result } from '@nohemi/domain-core';
import type {
  EdicionProveedorValidada, EstadoRecepcion, LineaSugerida, OcDetalle, OcResumen, ProveedorDetalle, ProveedorResumen, RecepcionDetalle, RecepcionResumen,
  RegimenTributario, TipoIdentificacion,
} from '@nohemi/contracts';
import type { EstadoOc } from '../dominio/orden-compra';
import type { ProductoContable, TipoDiscrepancia } from '../dominio/recepcion';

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

// — Recepción ciega —

export interface LineaOcParaRecepcion {
  readonly lineaOcId: string;
  readonly productoId: string;
  readonly cantidadBase: string;
  readonly recibidaBase: string;
  readonly costoUnitario: string;
  readonly descuentoPct: string;
  readonly factor: string;
  readonly tarifaPct: string | null;
}

export interface ContextoRecepcion {
  readonly oc: {
    readonly id: string;
    readonly numero: string;
    readonly estado: EstadoOc;
    readonly proveedorId: string;
    readonly bodegaId: string;
    readonly sucursalId: string;
    readonly creadaPorId: string;
    readonly aprobadaPorId: string | null;
    readonly recepcionAbierta: string | null;
    readonly lineas: readonly LineaOcParaRecepcion[];
  } | null;
  readonly productos: ReadonlyMap<string, ProductoContable & { readonly tarifaPct: string | null }>;
  /** "productoId|numero" de series que ya existen en el sistema. */
  readonly seriesExistentes: ReadonlySet<string>;
  /** La factura ya fue causada o está en otra recepción abierta del mismo proveedor. */
  readonly facturaUsada: boolean;
  readonly proveedor: { readonly plazoDias: number; readonly prontoPagoPct: string; readonly prontoPagoDias: number } | null;
}

export interface LineaRecepcionPersistible {
  readonly productoId: string;
  readonly lineaOcId: string | null;
  readonly contadaBase: string;
  readonly averiadaBase: string;
  readonly series: readonly string[];
  readonly observacion: string | null;
}

export interface CabeceraRecepcionPersistible {
  readonly ordenCompraId: string;
  readonly bodegaId: string;
  readonly facturaNumero: string;
  readonly remisionProveedor: string | null;
  readonly valorFlete: string;
  readonly valorSeguro: string;
  readonly recibidoPorId: string;
  readonly fechaContable: string;
  readonly lineas: readonly LineaRecepcionPersistible[];
  readonly discrepancias: readonly { readonly tipo: TipoDiscrepancia; readonly productoId: string; readonly cantidadBase: string }[];
}

/** Todo lo que se aplica al aprobar (o al registrar sin diferencias) en una sola transacción. */
export interface AplicacionRecepcion {
  readonly aprobadorId: string | null;
  readonly ahora: Date;
  readonly terminalId: string | null;
  readonly usuarioId: string;
  readonly fechaContable: string;
  readonly valorFlete: string;
  readonly valorSeguro: string;
  readonly cerrarSaldo: boolean;
  /** Nota del gerente que aprueba. */
  readonly observacion: string | null;
  /** Por producto: lo que entra al Kardex y a qué costo. */
  readonly entradas: readonly {
    readonly productoId: string;
    readonly lineaOcId: string | null;
    readonly aceptadaBase: string;
    /** Con flete y seguro: entra al Kardex. */
    readonly costoEntrada: string;
    /** Neto de la OC, sin gastos: último costo del proveedor. */
    readonly costoBase: string;
    readonly series: readonly string[];
  }[];
  /** Decisión por tipo de discrepancia y producto: "SOBRANTE|productoId" → aceptado. */
  readonly sobrantesAceptados: ReadonlySet<string>;
  readonly cxp: {
    readonly proveedorId: string;
    readonly numero: string;
    readonly fechaEmision: string;
    readonly fechaVencimiento: string;
    readonly subtotal: string;
    readonly impuestos: string;
    readonly total: string;
    readonly prontoPagoPct: string;
    readonly prontoPagoHasta: string | null;
  } | null;
}

export interface RecepcionParaAprobar {
  readonly id: string;
  readonly numero: string;
  readonly estado: EstadoRecepcion;
  readonly sucursalId: string;
  readonly recibidoPorId: string;
  readonly ordenCompraId: string;
  readonly proveedorId: string;
  readonly facturaNumero: string;
  readonly fechaContable: string;
  readonly valorFlete: string;
  readonly valorSeguro: string;
  readonly lineas: readonly (LineaRecepcionPersistible & { readonly id: string })[];
  readonly actas: readonly { readonly tipo: TipoDiscrepancia; readonly productoId: string; readonly cantidadBase: string }[];
}

export type FilaRecepcionResumen = Required<Omit<RecepcionResumen, 'total'>> & { readonly total: string | null; readonly sucursalId: string };
export type FilaRecepcionDetalle = Omit<RecepcionDetalle, 'ciega'> & { readonly sucursalId: string };

export interface RecepcionesRepositorio {
  contexto(ordenCompraId: string, productoIds: readonly string[], series: readonly { productoId: string; numero: string }[], facturaNumero: string): Promise<ContextoRecepcion>;
  /** Registra el conteo; si `aplicacion` viene, lo aplica en la misma transacción (recepción sin diferencias). */
  registrar(d: CabeceraRecepcionPersistible, aplicacion: AplicacionRecepcion | null): Promise<Result<{ id: string; numero: string }, DomainError>>;
  paraAprobar(id: string): Promise<RecepcionParaAprobar | null>;
  aplicar(id: string, a: AplicacionRecepcion): Promise<Result<void, DomainError>>;
  rechazar(id: string, decididaPorId: string, ahora: Date, motivo: string): Promise<Result<void, DomainError>>;
  listar(f: { q?: string | undefined; estado?: EstadoRecepcion | undefined; ordenCompraId?: string | undefined; sucursales: readonly string[] | null }, limite: number): Promise<FilaRecepcionResumen[]>;
  detalle(id: string): Promise<FilaRecepcionDetalle | null>;
}

export const PROVEEDORES = Symbol('PROVEEDORES');
export const ORDENES_COMPRA = Symbol('ORDENES_COMPRA');
export const RECEPCIONES = Symbol('RECEPCIONES');