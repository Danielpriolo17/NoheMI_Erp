import type {
    AlcanceConteoValidado, BodegaRef, CertificadoSerie, ConteoResumen, EstadoConteo, FiltroConteos, ResumenConteos, 
    CuentaInvestigacion, DecisionInvestigacion, Existencia, FiltroAjustes, ListaBodegas, MovimientoKardex, 
    ResponsableTransporte, ResumenTraslados,
    TrasladoResumen,
    TrasladoDetalle,
    SerieResumen,
} from '@nohemi/contracts';
import type { DomainError, Result } from '@nohemi/domain-core';
import type { ContextoPropuesta, LineaPropuesta, MotivoAjusteManual, ProductoAjustable } from '../dominio/ajustes';
import type { ClaseAbc, Evaluacion, LineaConDiferencia, LineaEvaluable, LineaPlanAjuste, MotivoDiferencia, SerieConocida } from '../dominio/conteos';
import type { Naturaleza } from '../dominio/kardex';
import { LineaDespacho, LineaEnviada, ProductoTrasladable, ResultadoRecepcionTraslado } from '../dominio/traslados';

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
  /** Salida por venta: pasa de disponible a custodia (el físico sale después). */
  readonly aCustodia?: boolean;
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
  /** Conteo cíclico del que nació (RF-11). */
  readonly conteo: { id: string; numero: string } | null;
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

export type FilaAjusteResumen = Omit<FilaAjusteDetalle, 'lineas' | 'motivoRechazo' | 'conteo'> & {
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

// — Conteos cíclicos (RF-11) —

export interface BodegaConteo {
  readonly id: string;
  readonly codigo: string;
  readonly sucursalId: string;
  readonly esVirtual: boolean;
  readonly activa: boolean;
}

export interface CandidatoConteo {
  readonly productoId: string;
  readonly clase: ClaseAbc | null;
  readonly ubicacionId: string | null;
  /** Tolerancia de reconteo de su categoría, en %. */
  readonly tolerancia: string;
  /** Ya está en otro conteo abierto de la bodega. */
  readonly enOtroConteo: boolean;
}

export interface CabeceraConteo {
  readonly id: string;
  readonly numero: string;
  readonly estado: EstadoConteo;
  readonly bodegaId: string;
  readonly sucursalId: string;
  readonly creadoPorId: string;
  readonly urgente: boolean;
  /** Quienes registraron algún conteo (no pueden aprobar). */
  readonly contadoresIds: readonly string[];
}

export interface LineaParaRegistrar {
  readonly id: string;
  readonly productoId: string;
  readonly sku: string;
  readonly decimales: number;
  readonly controlaSerie: boolean;
  readonly requiereReconteo: boolean;
  readonly conteo1PorId: string | null;
  readonly conteo2PorId: string | null;
}

export interface ConteoPersistible {
  readonly bodegaId: string;
  readonly alcance: Readonly<Record<string, unknown>>;
  readonly urgente: boolean;
  readonly creadoPorId: string;
  readonly corte: Date;
  readonly lineas: readonly CandidatoConteo[];
}

export interface AprobacionPersistible {
  readonly conteoId: string;
  readonly numero: string;
  readonly bodegaId: string;
  readonly urgente: boolean;
  /** Quien programó el conteo: figura como solicitante de los ajustes (SoD con quien aprueba). */
  readonly solicitanteId: string;
  readonly aprobadorId: string;
  readonly terminalId: string | null;
  readonly justificacion: string;
  readonly motivos: ReadonlyMap<string, MotivoDiferencia | null>;
  readonly grupos: ReadonlyMap<MotivoDiferencia, readonly LineaPlanAjuste[]>;
  readonly fechaContable: string;
  readonly ahora: Date;
}

/** Fila de lista con los agregados de sus líneas. */
export type FilaConteoResumen = Omit<ConteoResumen, 'alcance' | 'ira' | 'valorNeto'> & {
  readonly alcance: unknown;
  readonly sucursalId: string;
  readonly exactas: number;
  readonly evaluadas: number;
  /** Σ diferencia × costo (el del ajuste o, antes de aprobar, el CPP vigente). */
  readonly valorNeto: string | null;
};

export interface FilaLineaConteo {
  readonly id: string;
  readonly producto: { id: string; sku: string; nombre: string; unidadBase: string; decimales: number; controlaSerie: boolean };
  readonly cpp: string;
  readonly ubicacion: string | null;
  readonly clase: ClaseAbc | null;
  readonly agregada: boolean;
  readonly requiereReconteo: boolean;
  readonly congelado: string;
  readonly tolerancia: string;
  readonly conteo1: string | null;
  readonly conteo1Por: { id: string; nombre: string } | null;
  readonly teorico1: string | null;
  readonly series1: string[];
  readonly conteo2: string | null;
  readonly conteo2Por: { id: string; nombre: string } | null;
  readonly teorico2: string | null;
  readonly series2: string[];
  readonly diferencia: string | null;
  readonly exacta: boolean | null;
  readonly seriesFaltantes: string[];
  readonly seriesSobrantes: string[];
  readonly motivo: MotivoDiferencia | null;
  readonly costoUnitario: string | null;
}

export interface FilaConteoDetalle {
  readonly cabecera: FilaConteoResumen;
  readonly creadoPorId: string;
  readonly terminadoPor: { id: string; nombre: string } | null;
  readonly aprobadoPor: { id: string; nombre: string } | null;
  readonly justificacion: string | null;
  readonly observacion: string | null;
  readonly lineas: readonly FilaLineaConteo[];
  readonly ajustes: readonly { id: string; numero: string; motivo: MotivoDiferencia }[];
}

export interface ExactitudPorClase {
  readonly clase: ClaseAbc | 'SIN_CLASE';
  readonly lineas: number;
  readonly exactas: number;
  readonly sobrantes: string;
  readonly faltantes: string;
}

export interface ConteosRepositorio {
  bodega(id: string): Promise<BodegaConteo | null>;
  /** Valor crudo del parámetro conteos.frecuencia_dias. */
  frecuencias(): Promise<unknown>;
  /** Valor crudo del parámetro contabilidad.cuentas_ajuste_inventario. */
  cuentas(): Promise<unknown>;
  nombresCategorias(ids: readonly string[]): Promise<string[]>;
  /** Productos que cumplen el alcance, los que llevan más tiempo sin contarse primero. */
  seleccionar(a: AlcanceConteoValidado, frecuencias: Readonly<Record<ClaseAbc, number>>, ahora: Date): Promise<CandidatoConteo[]>;
  /** Crea el conteo y congela el saldo físico de cada línea en la misma transacción. */
  crear(d: ConteoPersistible): Promise<{ id: string; numero: string }>;
  cabecera(id: string): Promise<CabeceraConteo | null>;
  linea(conteoId: string, lineaId: string): Promise<LineaParaRegistrar | null>;
  seriesConocidas(productoId: string, numeros: readonly string[]): Promise<Map<string, SerieConocida>>;
  /** Guarda lo contado junto con el teórico de ese instante; falla si el conteo ya cambió de ronda. */
  registrar(conteoId: string, lineaId: string, ronda: 1 | 2, usuarioId: string, cantidadBase: string, series: readonly string[], ahora: Date): Promise<Result<void, DomainError>>;
  productoAgregable(productoId: string): Promise<{ sku: string; activo: boolean; esKit: boolean } | null>;
  /** Producto encontrado fuera del alcance: su saldo al corte = físico actual − movimientos desde el corte. */
  agregarLinea(conteoId: string, productoId: string): Promise<Result<{ lineaId: string }, DomainError>>;
  lineasEvaluables(conteoId: string): Promise<LineaEvaluable[]>;
  aplicarEvaluacion(
    conteoId: string,
    desde: 'EN_CONTEO' | 'EN_RECONTEO',
    hacia: 'EN_RECONTEO' | 'PENDIENTE_APROBACION',
    evaluaciones: readonly Evaluacion[],
    usuarioId: string,
  ): Promise<Result<void, DomainError>>;
  lineasConDiferencia(conteoId: string): Promise<LineaConDiferencia[]>;
  /** Ajustes por motivo directo al Kardex, motivo y costo en cada línea y conteo APROBADO. */
  aprobar(d: AprobacionPersistible): Promise<Result<{ ajustes: { id: string; numero: string }[] }, DomainError>>;
  anular(conteoId: string, motivo: string): Promise<boolean>;
  listar(
    f: Pick<FiltroConteos, 'estado' | 'bodegaId' | 'q'> & { aprobadoDesde?: Date; aprobadoHasta?: Date },
    sucursales: readonly string[] | null,
    limite: number,
  ): Promise<{ filas: FilaConteoResumen[]; hayMas: boolean }>;
  detalle(id: string): Promise<FilaConteoDetalle | null>;
  resumen(sucursales: readonly string[] | null): Promise<ResumenConteos>;
  exactitudPorClase(f: { bodegaId?: string | undefined; desde: Date; hasta: Date }, sucursales: readonly string[] | null): Promise<ExactitudPorClase[]>;
  /** Valor de cada producto activo para el Pareto: costo de lo vendido desde `desde` o, sin ventas, valor del inventario. */
  valoresAbc(desde: Date): Promise<{ base: 'VENTAS' | 'INVENTARIO'; items: { productoId: string; valor: string }[] }>;
  guardarAbc(clases: ReadonlyMap<string, ClaseAbc>): Promise<void>;
}

export const CONTEOS = Symbol('CONTEOS');