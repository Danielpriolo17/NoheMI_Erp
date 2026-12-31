import type {
  AntiguedadCustodia, ConciliacionCustodia, EstadoCustodia, FiltroAlistamientoValidado, FiltroConciliacionValidado, ListaAlistamiento, OrdenAlistamientoDetalle,
  OrdenSalidaVista, SalidaAutorizada, ValeDetalle, ValeEmitido,
} from '@nohemi/contracts';
import type { DomainError, Result } from '@nohemi/domain-core';
import type { CierreAlistamiento, LineaPorAlistar, PendienteVale } from '../dominio/entregas';

export const ENTREGAS = Symbol('ENTREGAS');

export interface Alcance {
  /** null: todas las sedes. */
  readonly sucursales: readonly string[] | null;
}

export type OrdenAlistamientoBruta = Omit<OrdenAlistamientoDetalle, 'permisos'> & {
  readonly sucursalId: string;
  readonly bodegaId: string;
  readonly asignadoAId: string | null;
  readonly valeId: string | null;
  readonly porAlistar: readonly LineaPorAlistar[];
};

export type SalidaBruta = OrdenSalidaVista & { readonly sucursalId: string; readonly cajeroId: string };

export interface FacturaCustodia {
  readonly id: string;
  readonly documento: string;
  readonly estado: string;
  readonly clienteId: string;
  readonly sucursalId: string;
  readonly pendientes: ReadonlyMap<string, PendienteVale & { readonly productoId: string }>;
}

export interface EntregasRepositorio {
  listarAlistamiento(f: FiltroAlistamientoValidado, a: Alcance): Promise<ListaAlistamiento>;
  ordenAlistamiento(id: string): Promise<OrdenAlistamientoBruta | null>;
  /** PENDIENTE → EN_ALISTAMIENTO a nombre del bodeguero. */
  tomar(id: string, usuarioId: string, ahora: Date): Promise<Result<true, DomainError>>;
  /**
   * Cierra la orden, bloquea los SKU con faltante (CB-02) y, si se entrega en mostrador o patio,
   * crea la orden de salida lista para portería con su código de un solo uso.
   */
  finalizar(c: {
    readonly ordenId: string;
    readonly cierre: CierreAlistamiento;
    readonly observaciones: string | null;
    readonly ahora: Date;
    readonly codigo: (salidaId: string, numero: string) => string;
  }): Promise<Result<{ salida: { id: string; numero: string } | null; esperaDespacho: boolean }, DomainError>>;
  salida(id: string): Promise<SalidaBruta | null>;
  salidaPorHash(hash: string): Promise<SalidaBruta | null>;
  /** Portería: la mercancía sale de custodia y del físico; la factura registra lo entregado. */
  autorizarSalida(id: string, usuarioId: string, ahora: Date): Promise<Result<SalidaAutorizada, DomainError>>;
  estadoCustodia(clienteId: string, hoy: string, diasAlerta: number, a: Alcance): Promise<EstadoCustodia | null>;
  facturaCustodia(facturaId: string): Promise<FacturaCustodia | null>;
  persona(id: string): Promise<{ readonly id: string; readonly clienteId: string; readonly activa: boolean; readonly nombre: string } | null>;
  emitirVale(v: {
    readonly facturaId: string;
    readonly bodegaId: string;
    readonly personaId: string;
    readonly emitidoPorId: string;
    readonly firmaTrazo: string | null;
    readonly firmaFisica: boolean;
    readonly observaciones: string | null;
    readonly lineas: readonly { readonly facturaLineaId: string; readonly productoId: string; readonly cantidad: string }[];
  }): Promise<Result<ValeEmitido, DomainError>>;
  vale(id: string): Promise<(ValeDetalle & { readonly sucursalId: string }) | null>;
  antiguedad(a: Alcance, hoy: string, diasAlerta: number): Promise<AntiguedadCustodia>;
  conciliacion(f: FiltroConciliacionValidado, a: Alcance): Promise<ConciliacionCustodia>;
  diasAlerta(): Promise<unknown>;
}