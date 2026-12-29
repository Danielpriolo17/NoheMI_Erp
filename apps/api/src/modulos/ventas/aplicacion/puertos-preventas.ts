import type { EstadoPreventa, FiltroPreventasValidado, PreventaResumen } from '@nohemi/contracts';
import type { DomainError, Result } from '@nohemi/domain-core';
import type { Existencia } from '../dominio/preventas';

export const PREVENTAS = Symbol('PREVENTAS');

export interface LineaPreventaNueva {
  readonly orden: number;
  readonly productoId: string;
  readonly productoUnidadId: string;
  readonly bodegaId: string;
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

export interface PreventaNueva {
  readonly clienteId: string | null;
  readonly vendedorId: string;
  readonly sucursalId: string;
  readonly terminalId: string | null;
  readonly expiraEn: Date;
  readonly subtotal: string;
  readonly impuestos: string;
  readonly total: string;
  readonly observaciones: string | null;
  readonly aprobacionId: string | null;
  readonly lineas: readonly LineaPreventaNueva[];
}

/** Lo necesario para decidir visibilidad y permisos. */
export interface PreventaRef {
  readonly id: string;
  readonly codigoTicket: string;
  readonly estado: EstadoPreventa;
  readonly vendedorId: string;
  readonly sucursalId: string;
  readonly expiraEn: Date;
  readonly total: string;
}

export interface LineaPreventaBruta {
  readonly id: string;
  readonly orden: number;
  readonly productoId: string;
  readonly productoUnidadId: string;
  readonly sku: string;
  readonly nombre: string;
  readonly unidad: string;
  readonly factor: string;
  readonly bodega: { readonly id: string; readonly nombre: string };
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

export interface PreventaBruta {
  readonly resumen: Omit<PreventaResumen, 'estado'> & { readonly estado: EstadoPreventa };
  readonly vendedorId: string;
  readonly subtotal: string;
  readonly impuestos: string;
  readonly observaciones: string | null;
  readonly descuentoAutorizado: boolean;
  readonly cobradaEn: Date | null;
  readonly anulacion: { readonly en: Date; readonly por: string; readonly motivo: string } | null;
  readonly lineas: readonly LineaPreventaBruta[];
}

export interface PreventasRepositorio {
  /** Disponible y bloqueo por producto × bodega (los kits, por sus componentes). */
  existencias(pares: readonly { productoId: string; bodegaId: string }[]): Promise<Map<string, Existencia>>;
  sucursalDeTerminal(terminalId: string): Promise<string | null>;
  crear(p: PreventaNueva): Promise<Result<{ id: string; codigoTicket: string }, DomainError>>;
  referencia(id: string): Promise<PreventaRef | null>;
  idPorTicket(codigo: string): Promise<string | null>;
  listar(
    f: FiltroPreventasValidado,
    alcance: { readonly vendedorId: string | null; readonly sucursales: readonly string[] | null },
    ahora: Date,
    porPagina: number,
  ): Promise<{ elementos: (Omit<PreventaResumen, 'estado'> & { estado: EstadoPreventa })[]; total: number }>;
  detalle(id: string): Promise<PreventaBruta | null>;
  /** Solo si sigue ABIERTA y vigente; si no, TRANSICION_INVALIDA. */
  anular(id: string, usuarioId: string, motivo: string, ahora: Date): Promise<Result<true, DomainError>>;
  /** Marca VENCIDA las abiertas cuyo ticket expiró. Devuelve cuántas. */
  vencer(ahora: Date): Promise<number>;
}