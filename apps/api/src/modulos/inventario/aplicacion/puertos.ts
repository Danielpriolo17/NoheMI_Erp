import type { BodegaRef, Existencia, FiltroAjustes, ListaBodegas, MovimientoKardex } from '@nohemi/contracts';
import type { DomainError, Result } from '@nohemi/domain-core';
import type { ContextoPropuesta, LineaPropuesta, MotivoAjusteManual, ProductoAjustable } from '../dominio/ajustes';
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