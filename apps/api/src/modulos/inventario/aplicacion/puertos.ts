import type {
  BodegaRef, CertificadoSerie, CuentaInvestigacion, DecisionInvestigacion, Existencia, FiltroAjustes, ListaBodegas, MovimientoKardex, ResponsableTransporte, ResumenTraslados,
  SerieResumen, TrasladoDetalle, TrasladoResumen,
} from '@nohemi/contracts';
import type { DomainError, Result } from '@nohemi/domain-core';
import type { ContextoPropuesta, LineaPropuesta, MotivoAjusteManual, ProductoAjustable } from '../dominio/ajustes';
import type { LineaDespacho, LineaEnviada, ProductoTrasladable, ResultadoRecepcionTraslado } from '../dominio/traslados';
import type { Naturaleza } from '../dominio/kardex';

// — Motor de Kardex (lo usan ajustes y, en adelante, compras, traslados y ventas) —

export type TipoKardex =
  | 'ENTRADA_COMPRA'
  | 'ENTRADA_TRASLADO'
  | 'ENTRADA_DEVOLUCION_CLIENTE'
  | 'ENTRADA_CANCELACION_CUSTODIA'
  | 'ENTRADA_AJUSTE'
  | 'ENTRADA_KIT_COMPONENTE_DEVUELTO'
  | 'SALIDA_VENTA'
  | 'SALIDA_TRASLADO'
  | 'SALIDA_DEVOLUCION_PROVEEDOR'
  | 'SALIDA_AJUSTE'
  | 'SALIDA_MERMA_CORTE'
  | 'SALIDA_AVERIA';

export type TipoDocumentoKardex = 'AJUSTE' | 'RECEPCION' | 'TRASLADO' | 'FACTURA_ELECTRONICA' | 'TIRILLA_POS' | 'NOTA_CREDITO' | 'CONTEO';

export interface DocumentoKardex {
  readonly tipo: TipoDocumentoKardex;
  readonly id: string;
  readonly numero: string;
  readonly usuarioId: string;
  readonly terminalId: string | null;
  /** AAAA-MM-DD en la zona horaria del negocio. */
  readonly fechaContable: string;
}

export interface MovimientoPlaneado {
  readonly productoId: string;
  readonly bodegaId: string;
  readonly tipo: TipoKardex;
  readonly naturaleza: Naturaleza;
  /** Unidad base, > 0. */
  readonly cantidad: string;
  /** Entradas: costo por unidad base (sin él, al CPP vigente). */
  readonly costoUnitario?: string;
}

export type EstadoSerie = 'EN_STOCK' | 'VENDIDA' | 'EN_CUSTODIA' | 'ENTREGADA' | 'DEVUELTA' | 'EN_GARANTIA' | 'DADA_DE_BAJA';

export interface CambioSerie {
  readonly productoId: string;
  readonly numero: string;
  readonly estadoNuevo: EstadoSerie;
  /** Bodega donde queda la serie (null si salió del inventario). */
  readonly bodegaId: string | null;
}

// — Consultas —

export interface FiltroExistenciasValidado {
  readonly q?: string | undefined;
  readonly bodegaId?: string | undefined;
  readonly categoriaId?: string | undefined;
  readonly conSaldo: boolean;
  readonly limite: number;
  readonly desde: number;
}

/** Fila de existencias con costos completos: el controlador enmascara según capacidades. */
export type FilaExistencia = Omit<Existencia, 'equivalencia'> & {
  readonly cpp: string;
  readonly presentaciones: readonly { readonly codigo: string; readonly factor: string }[];
};

export interface FiltroKardexValidado {
  readonly productoId: string;
  readonly bodegaId?: string | undefined;
  readonly desde?: string | undefined;
  readonly hasta?: string | undefined;
  readonly limite: number;
  readonly antesDe?: string | undefined;
}

export type FilaKardex = Required<MovimientoKardex>;

export interface ConsultasInventario {
  bodegas(): Promise<ListaBodegas>;
  /** Sucursal de una bodega activa (null si no existe o está inactiva). */
  bodega(id: string): Promise<(BodegaRef & { sucursalId: string; esVirtual: boolean }) | null>;
  existencias(f: FiltroExistenciasValidado): Promise<{ filas: FilaExistencia[]; hayMas: boolean; valorTotal: string }>;
  existenciasProducto(productoId: string): Promise<{ filas: FilaExistencia[]; cpp: string; unidadBase: string } | null>;
  productoKardex(id: string): Promise<{ id: string; sku: string; nombre: string; unidadBase: string } | null>;
  /** Del más reciente al más antiguo; pide limite + 1 para saber si hay más. */
  kardex(f: FiltroKardexValidado): Promise<FilaKardex[]>;
}

// — Ajustes —

export interface ProductoParaAjuste extends ProductoAjustable {
  readonly cpp: string;
  readonly presentaciones: ReadonlyMap<string, string>;
  readonly presentacionBase: string;
}

export interface CabeceraAjuste {
  readonly id: string;
  readonly numero: string;
  readonly estado: string;
  readonly motivo: MotivoAjusteManual;
  readonly bodegaId: string;
  readonly sucursalId: string;
  readonly solicitadoPorId: string;
  readonly lineas: readonly (LineaPropuesta & { readonly id: string; readonly sku: string; readonly cpp: string })[];
}

export interface NuevoAjustePersistible {
  readonly bodegaId: string;
  readonly motivo: MotivoAjusteManual;
  readonly justificacion: string;
  readonly solicitadoPorId: string;
  readonly fechaContable: string;
  readonly lineas: readonly LineaPropuesta[];
}

export interface FilaAjusteDetalle {
  readonly id: string;
  readonly numero: string;
  readonly bodega: BodegaRef;
  readonly motivo: MotivoAjusteManual;
  readonly estado: 'PENDIENTE' | 'APROBADO' | 'RECHAZADO' | 'ANULADO';
  readonly justificacion: string;
  readonly solicitadoPor: { id: string; nombre: string };
  readonly aprobadoPor: { id: string; nombre: string } | null;
  readonly creadoEn: string;
  readonly decididoEn: string | null;
  readonly motivoRechazo: string | null;
  readonly lineas: readonly {
    readonly id: string;
    readonly producto: { id: string; sku: string; nombre: string; unidadBase: { codigo: string; decimales: number }; controlaSerie: boolean };
    readonly cantidadBase: string;
    readonly series: readonly string[];
    readonly costoUnitario: string | null;
    readonly cpp: string;
    readonly disponible: string;
  }[];
}

export type FilaAjusteResumen = Omit<FilaAjusteDetalle, 'lineas' | 'motivoRechazo'> & {
  readonly lineas: number;
  /** null si alguna línea no tiene costo. */
  readonly valorTotal: string | null;
};

export interface AjustesRepositorio {
  contexto(bodegaId: string, productoIds: readonly string[], series: readonly { productoId: string; numero: string }[]): Promise<
    Omit<ContextoPropuesta, 'productos'> & { readonly productos: ReadonlyMap<string, ProductoParaAjuste> }
  >;
  crear(d: NuevoAjustePersistible): Promise<{ id: string; numero: string }>;
  cabecera(id: string): Promise<CabeceraAjuste | null>;
  detalle(id: string): Promise<FilaAjusteDetalle | null>;
  listar(f: Required<Omit<FiltroAjustes, 'estado' | 'bodegaId'>> & Pick<FiltroAjustes, 'estado' | 'bodegaId'>, soloDe: string | null): Promise<{ filas: FilaAjusteResumen[]; hayMas: boolean }>;
  /** PENDIENTE → RECHAZADO | ANULADO. false si ya no estaba pendiente. */
  cerrar(id: string, estado: 'RECHAZADO' | 'ANULADO', usuarioId: string): Promise<boolean>;
  /**
   * En una sola transacción con bloqueo de filas (CB-04): registra los movimientos en el
   * Kardex, fija el costo final de cada línea, mueve las series y marca el ajuste APROBADO.
   */
  aprobar(
    id: string,
    aprobadorId: string,
    documento: DocumentoKardex,
    ahora: Date,
    lineas: readonly { readonly lineaId: string; readonly movimiento: MovimientoPlaneado }[],
    series: readonly CambioSerie[],
  ): Promise<Result<void, DomainError>>;
}

export const CONSULTAS_INVENTARIO = Symbol('CONSULTAS_INVENTARIO');
export const AJUSTES = Symbol('AJUSTES');

// — Reposición: parámetros de stock, alertas y sugerencias (RF-08 / RF-09) —

export interface ParametrosStockValidados {
  readonly stockMinimo: string;
  readonly stockMaximo: string;
  readonly diasReposicion: number;
}

export interface FilaReposicion {
  readonly producto: {
    readonly id: string;
    readonly sku: string;
    readonly nombre: string;
    readonly unidadBase: string;
    readonly decimales: number;
    readonly marca: string | null;
    readonly categoria: string;
    readonly cpp: string;
    readonly costoUltimo: string;
  };
  readonly bodega: BodegaRef;
  readonly fisico: string;
  readonly disponible: string;
  readonly stockMinimo: string;
  readonly stockMaximo: string;
  readonly diasReposicion: number;
  /** Salidas por venta y merma en la ventana de historia. */
  readonly salidasPeriodo: string;
  /** Pendiente en órdenes de compra aprobadas (Hito 2.3; hoy 0). */
  readonly porRecibir: string;
  /** Empaque de compra más grande (factor entero > 1); null = se compra en unidad base. */
  readonly empaqueCompra: { readonly codigo: string; readonly factor: string } | null;
}

export interface ReposicionRepositorio {
  producto(id: string): Promise<{ unidadBase: { codigo: string; decimales: number } } | null>;
  parametrosProducto(productoId: string): Promise<
    { bodega: BodegaRef & { sucursal: string; sucursalId: string }; stockMinimo: string; stockMaximo: string; diasReposicion: number; disponible: string; fisico: string }[]
  >;
  guardarParametros(productoId: string, bodegaId: string, p: ParametrosStockValidados): Promise<ParametrosStockValidados | null>;
  /** Solo filas con algún parámetro definido, de productos no inactivos. */
  parametrizadas(f: { bodegaId?: string | undefined; categoriaId?: string | undefined; q?: string | undefined }, diasHistoria: number): Promise<FilaReposicion[]>;
}

// — Merma de corte y apertura de empaques (CB-05) —

export interface ContextoMermaPersistido {
  readonly producto: {
    readonly sku: string;
    readonly esKit: boolean;
    readonly controlaSerie: boolean;
    readonly estado: string;
    readonly decimales: number;
    readonly unidadBase: string;
    readonly categoria: string;
    readonly topePct: string;
  };
  readonly empaque: { readonly codigo: string; readonly factor: string } | null;
  readonly acumulado: { readonly salidasMes: string; readonly mermaMes: string; readonly umbralSuperado: boolean };
}

export interface MermasRepositorio {
  contexto(productoId: string, presentacionId: string | null, periodo: number): Promise<ContextoMermaPersistido | null>;
  /** Documento de merma (ajuste MERMA_CORTE aprobado por política CB-05) + Kardex en una transacción. */
  registrar(d: {
    bodegaId: string;
    productoId: string;
    cantidad: string;
    justificacion: string;
    usuarioId: string;
    terminalId: string | null;
    fechaContable: string;
    ahora: Date;
  }): Promise<Result<{ id: string; numero: string }, DomainError>>;
  /** Fuera de la transacción revertida: marca el SKU y abre la alerta para auditoría. */
  notificarExceso(d: {
    productoId: string;
    periodo: number;
    sucursalId: string;
    usuarioId: string;
    detalle: Record<string, unknown>;
  }): Promise<void>;
  acumulado(productoId: string, periodo: number): Promise<{ salidas: string; merma: string }>;
  control(periodo: number, soloExcedidas: boolean): Promise<
    {
      producto: { id: string; sku: string; nombre: string; unidadBase: string };
      categoria: { nombre: string; topeMermaPct: string };
      salidas: string;
      merma: string;
      umbralSuperado: boolean;
    }[]
  >;
}

// — Trazabilidad de series (RF-09) —

export interface SeriesRepositorio {
  listar(f: { q?: string | undefined; productoId?: string | undefined; estado?: string | undefined }, limite: number): Promise<SerieResumen[]>;
  certificado(id: string): Promise<Omit<CertificadoSerie, 'emitidoEn'> | null>;
}

export const REPOSICION = Symbol('REPOSICION');
export const MERMAS = Symbol('MERMAS');
export const SERIES = Symbol('SERIES');

// — Traslados (RF-10) —

export interface BodegaTrasladable {
  readonly id: string;
  readonly codigo: string;
  readonly nombre: string;
  readonly sucursalId: string;
  readonly esVirtual: boolean;
  readonly activa: boolean;
}

export interface ContextoDespacho {
  readonly origen: BodegaTrasladable | null;
  readonly destino: BodegaTrasladable | null;
  readonly responsable: { readonly id: string; readonly activo: boolean } | null;
  readonly productos: ReadonlyMap<string, ProductoTrasladable>;
  /** productoId → disponible en el origen. */
  readonly disponibles: ReadonlyMap<string, string>;
  /** "productoId|numero" de las series en stock en el origen. */
  readonly seriesEnOrigen: ReadonlySet<string>;
}

export interface DespachoPersistible {
  readonly origen: BodegaTrasladable;
  readonly destino: BodegaTrasladable;
  readonly responsableId: string;
  readonly transportador: string | null;
  readonly vehiculoPlaca: string | null;
  readonly lineas: readonly LineaDespacho[];
  readonly usuarioId: string;
  readonly terminalId: string | null;
  readonly fechaContable: string;
  readonly ahora: Date;
  readonly limite: Date;
}

export interface TrasladoParaRecibir {
  readonly id: string;
  readonly numero: string;
  readonly estado: 'EN_TRANSITO' | 'RECIBIDO' | 'RECIBIDO_CON_DIFERENCIA' | 'ANULADO';
  readonly origenSucursalId: string;
  readonly destinoSucursalId: string;
  readonly despachadoPorId: string;
  readonly responsableTransporteId: string;
  readonly lineas: readonly LineaEnviada[];
}

export interface CuentaParaResolver {
  readonly id: string;
  readonly estado: 'PENDIENTE' | 'APROBADO' | 'RECHAZADO' | 'ANULADO';
  readonly responsableId: string;
  readonly destinoSucursalId: string;
  readonly trasladoNumero: string;
}

export interface OperacionTraslado {
  readonly usuarioId: string;
  readonly terminalId: string | null;
  readonly fechaContable: string;
  readonly ahora: Date;
}

export type FilaTrasladoDetalle = Omit<TrasladoDetalle, 'ciega'> & { readonly origenSucursalId: string; readonly destinoSucursalId: string };

export interface TrasladosRepositorio {
  /** Valor crudo del parámetro traslados.horas_confirmacion. */
  horasConfirmacion(): Promise<unknown>;
  contextoDespacho(origenId: string, destinoId: string, responsableId: string, productoIds: readonly string[], series: readonly string[]): Promise<ContextoDespacho>;
  /** Origen → En Tránsito (de la sucursal destino), al CPP vigente. */
  despachar(d: DespachoPersistible): Promise<Result<{ id: string; numero: string }, DomainError>>;
  paraRecibir(id: string): Promise<TrasladoParaRecibir | null>;
  /** En Tránsito → destino; los faltantes → Investigación con su cuenta a cargo del transportador. */
  recibir(id: string, r: ResultadoRecepcionTraslado, op: OperacionTraslado): Promise<Result<void, DomainError>>;
  /** En Tránsito → origen. */
  anular(id: string, motivo: string, op: OperacionTraslado): Promise<Result<void, DomainError>>;
  cuenta(id: string): Promise<CuentaParaResolver | null>;
  resolver(id: string, decision: DecisionInvestigacion, resolucion: string, op: OperacionTraslado): Promise<Result<void, DomainError>>;
  listar(
    f: { q?: string | undefined; estado?: TrasladoResumen['estado'] | 'VENCIDOS' | undefined; bodegaId?: string | undefined; sucursales: readonly string[] | null },
    ahora: Date,
    limite: number,
  ): Promise<TrasladoResumen[]>;
  detalle(id: string, ahora: Date): Promise<FilaTrasladoDetalle | null>;
  investigaciones(estado: 'PENDIENTE' | 'RESUELTAS' | 'TODAS', sucursales: readonly string[] | null, limite: number): Promise<CuentaInvestigacion[]>;
  resumen(sucursales: readonly string[] | null, ahora: Date): Promise<ResumenTraslados>;
  /** Usuarios activos por nombre o usuario (máx. 50). */
  responsables(q: string | undefined): Promise<ResponsableTransporte[]>;
}

export const TRASLADOS = Symbol('TRASLADOS');