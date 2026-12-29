import type {
  CotizacionResumen, FiltroCotizacionesValidado, OpcionesCotizacion, PreventaDeCotizacion, TipoIdentificacion,
} from '@nohemi/contracts';
import type { DomainError, Result } from '@nohemi/domain-core';
import type { EstadoGuardado } from '../dominio/cotizaciones';

/** Línea liquidada lista para guardarse. */
export interface LineaCotizacionGuardar {
  readonly orden: number;
  readonly productoId: string;
  readonly productoUnidadId: string;
  readonly bodegaId: string | null;
  readonly cantidad: string;
  readonly cantidadBase: string;
  readonly precioLista: string;
  readonly descuentoVolumenPct: string;
  readonly descuentoManualPct: string;
  readonly precioUnitario: string;
  readonly ivaPct: string;
  readonly subtotal: string;
  readonly iva: string;
  readonly total: string;
}

export interface CabeceraCotizacion {
  readonly clienteId: string;
  readonly direccionId: string | null;
  readonly sucursalId: string;
  readonly listaPrecioId: string;
  readonly vigenciaDias: number;
  readonly vigenteHasta: string;
  readonly condiciones: string | null;
  readonly observaciones: string | null;
  readonly valorFlete: string;
  readonly subtotal: string;
  readonly impuestos: string;
  readonly total: string;
}

export interface LineaRef {
  readonly id: string;
  readonly orden: number;
  readonly productoId: string;
  readonly productoUnidadId: string;
  readonly sku: string;
  readonly nombre: string;
  readonly unidad: string;
  readonly esKit: boolean;
  readonly factor: string;
  readonly bodegaId: string | null;
  readonly cantidad: string;
  readonly cantidadBase: string;
  readonly convertidaBase: string;
  readonly reservadaBase: string;
  readonly precioLista: string;
  readonly descuentoVolumenPct: string;
  readonly descuentoManualPct: string;
  readonly precioUnitario: string;
  readonly ivaPct: string;
}

/** Lo necesario para decidir permisos, transiciones y conversiones. */
export interface CotizacionRef {
  readonly id: string;
  readonly numero: string;
  readonly estado: EstadoGuardado;
  readonly vendedorId: string;
  readonly clienteId: string;
  readonly sucursalId: string;
  readonly direccionId: string | null;
  readonly vigenciaDias: number;
  readonly vigenteHasta: string;
  readonly reservaHasta: Date | null;
  readonly condiciones: string | null;
  readonly observaciones: string | null;
  readonly valorFlete: string;
  readonly lineas: readonly LineaRef[];
}

export interface BodegaSede {
  readonly id: string;
  readonly nombre: string;
  readonly predeterminada: boolean;
}

export interface ReservaLinea {
  readonly lineaId: string;
  readonly productoId: string;
  readonly bodegaId: string;
  readonly cantidadBase: string;
}

export interface EmisionGuardar {
  readonly lineas: readonly (LineaCotizacionGuardar & { readonly id: string })[];
  readonly totales: { readonly subtotal: string; readonly impuestos: string; readonly total: string };
  readonly listaPrecioId: string;
  readonly emitidaEn: Date;
  readonly vigenteHasta: string;
  readonly reservaHasta: Date | null;
  readonly reservas: readonly ReservaLinea[];
  readonly aprobacionId: string | null;
}

export interface LineaPreventaGuardar {
  readonly lineaId: string;
  readonly orden: number;
  readonly productoId: string;
  readonly productoUnidadId: string;
  readonly bodegaId: string;
  readonly cantidad: string;
  readonly cantidadBase: string;
  readonly precioLista: string;
  readonly descuentoVolumenPct: string;
  readonly precioUnitario: string;
  readonly descuentoPct: string;
  readonly ivaPct: string;
  readonly subtotal: string;
  readonly iva: string;
  readonly total: string;
  /** Unidades reservadas que vuelven al disponible. */
  readonly liberarBase: string;
}

export interface ConversionGuardar {
  readonly preventa: {
    readonly vendedorId: string;
    readonly sucursalId: string;
    readonly terminalId: string | null;
    readonly clienteId: string;
    readonly expiraEn: Date;
    readonly subtotal: string;
    readonly impuestos: string;
    readonly total: string;
  };
  readonly lineas: readonly LineaPreventaGuardar[];
}

export interface DetalleCotizacionBruto {
  readonly id: string;
  readonly numero: string;
  readonly estado: EstadoGuardado;
  readonly cliente: {
    readonly id: string;
    readonly razonSocial: string;
    readonly tipoIdentificacion: TipoIdentificacion;
    readonly numeroIdentificacion: string;
    readonly dv: string | null;
    readonly email: string | null;
    readonly telefono: string | null;
    readonly direccion: string | null;
    readonly ciudad: string | null;
    readonly plazoDias: number;
    readonly cupo: string;
    readonly diasGracia: number;
    readonly bloqueoMotivo: string | null;
    readonly activo: boolean;
  };
  readonly obra: { readonly id: string; readonly nombreObra: string; readonly direccion: string; readonly ciudad: string | null; readonly contacto: string | null; readonly telefono: string | null } | null;
  readonly vendedor: { readonly id: string; readonly nombre: string };
  readonly sucursal: { readonly id: string; readonly nombre: string; readonly direccion: string | null; readonly ciudad: string | null };
  readonly lista: { readonly id: string; readonly nombre: string };
  readonly vigenciaDias: number;
  readonly vigenteHasta: string;
  readonly creadoEn: string;
  readonly emitidaEn: string | null;
  readonly reservaHasta: string | null;
  readonly condiciones: string | null;
  readonly observaciones: string | null;
  readonly valorFlete: string;
  readonly subtotal: string;
  readonly impuestos: string;
  readonly total: string;
  readonly lineas: readonly {
    readonly id: string;
    readonly orden: number;
    readonly productoId: string;
    readonly productoUnidadId: string;
    readonly sku: string;
    readonly nombre: string;
    readonly unidad: string;
    readonly unidadBase: string;
    readonly factor: string;
    readonly cantidad: string;
    readonly cantidadBase: string;
    readonly bodega: { readonly id: string; readonly nombre: string } | null;
    readonly precioLista: string;
    readonly descuentoVolumenPct: string;
    readonly descuentoManualPct: string;
    readonly precioUnitario: string;
    readonly ivaPct: string;
    readonly subtotal: string;
    readonly iva: string;
    readonly total: string;
    readonly convertidaBase: string;
    readonly reservadaBase: string;
  }[];
  readonly aprobacion: { readonly aprobador: string; readonly en: string } | null;
  readonly enviadaEn: string | null;
  readonly anulacion: { readonly motivo: string; readonly en: string; readonly por: string } | null;
  readonly preventas: readonly PreventaDeCotizacion[];
}

export interface FilaReporteBruta {
  readonly vendedorId: string;
  readonly vendedor: string;
  readonly emitidas: number;
  readonly convertidas: number;
  readonly parciales: number;
  readonly vencidas: number;
  readonly anuladas: number;
  readonly valorCotizado: string;
  readonly valorConvertido: string;
}

export interface CotizacionesRepositorio {
  /** Parámetros crudos: vigencia en días, máximo de horas de reserva y horas de un ticket de preventa. */
  parametros(): Promise<{ vigenciaDias: unknown; reservaHorasMax: unknown; vigenciaPreventaHoras: unknown }>;
  /** Sedes activas (todas si `sucursales` es null) con sus bodegas que facturan. */
  sedes(sucursales: readonly string[] | null): Promise<OpcionesCotizacion['sucursales']>;
  vendedores(): Promise<OpcionesCotizacion['vendedores']>;
  obraActivaDe(clienteId: string, direccionId: string): Promise<boolean>;
  crear(c: CabeceraCotizacion, lineas: readonly LineaCotizacionGuardar[], vendedorId: string): Promise<{ id: string; numero: string }>;
  referencia(id: string): Promise<CotizacionRef | null>;
  actualizarBorrador(id: string, c: CabeceraCotizacion, lineas: readonly LineaCotizacionGuardar[]): Promise<Result<void, DomainError>>;
  /** Emite en una transacción: precios vigentes, reserva de inventario y cambio de estado. */
  emitir(id: string, e: EmisionGuardar): Promise<Result<void, DomainError>>;
  /** Anula y devuelve al disponible lo que estuviera reservado. */
  anular(id: string, d: { motivo: string; usuarioId: string; en: Date }): Promise<Result<void, DomainError>>;
  registrarEnvio(id: string, en: Date): Promise<void>;
  listar(f: FiltroCotizacionesValidado, alcance: { vendedorId: string | null; sucursales: readonly string[] | null }, hoy: string, porPagina: number): Promise<{ filas: (Omit<CotizacionResumen, 'estado'> & { estadoGuardado: EstadoGuardado })[]; total: number }>;
  detalle(id: string): Promise<DetalleCotizacionBruto | null>;
  /** Disponible por producto × bodega. */
  disponibles(pares: readonly { productoId: string; bodegaId: string }[]): Promise<Map<string, string>>;
  /** Crea la preventa y avanza lo convertido en una transacción; rechaza si otra conversión ganó la carrera. */
  convertir(id: string, c: ConversionGuardar, nuevoEstado: 'CONVERTIDA' | 'CONVERTIDA_PARCIAL'): Promise<Result<{ id: string; codigoTicket: string }, DomainError>>;
  /** Devuelve al disponible las reservas vencidas. Retorna cuántas cotizaciones liberó. */
  liberarReservasVencidas(ahora: Date): Promise<number>;
  reporteConversion(desde: string, hasta: string, vendedorId: string | null, hoy: string, zona: string, inactivos: boolean): Promise<FilaReporteBruta[]>;
}

export const COTIZACIONES = Symbol('COTIZACIONES');