import type {
  DecisionConfirmacionValidada, EventoCarritoEntrada, FacturaDetalle, ModalidadEntrega, PagoPorConfirmar, PagoValidado, SaldoFavorDisponible, TipoDocumentoVenta, VentasTurno,
} from '@nohemi/contracts';
import type { AsyncResult, DomainError, Result } from '@nohemi/domain-core';
import type { NumeroAsignado } from '../../fiscal/aplicacion/emisor-numeracion';
import type { FiscalEscritura } from '../../fiscal/aplicacion/puertos';

export const COBROS = Symbol('COBROS');

/** Turno ABIERTO del cajero en la terminal de la sesión: sin él no se cobra. */
export interface ContextoCaja {
  readonly turnoId: string;
  readonly terminalId: string;
  readonly terminalCodigo: string;
  readonly sucursalId: string;
  readonly bodegaDescargaId: string | null;
}

export interface ClienteCobro {
  readonly id: string;
  readonly razonSocial: string;
  readonly identificacion: string;
  readonly activo: boolean;
  readonly plazoDias: number;
  readonly consumidorFinal: boolean;
  readonly direcciones: readonly { readonly id: string; readonly nombre: string; readonly direccion: string }[];
}

/** Línea ya liquidada (de la preventa o del motor de precios) con su bodega. */
export interface LineaCobro {
  readonly productoId: string;
  readonly productoUnidadId: string;
  readonly sku: string;
  readonly bodegaId: string;
  readonly cantidad: string;
  readonly cantidadBase: string;
  readonly factor: string;
  readonly precioLista: string;
  readonly descuentoVolumenPct: string;
  readonly descuentoManualPct: string;
  readonly precioUnitario: string;
  readonly ivaPct: string;
  readonly subtotal: string;
  readonly iva: string;
  readonly total: string;
  /** Unidad base que se alista ya (el resto queda en custodia). */
  readonly entregarAhoraBase: string;
}

export interface CobroNuevo {
  readonly facturaId: string;
  readonly operacionId: string;
  readonly tipo: TipoDocumentoVenta;
  readonly caja: ContextoCaja;
  readonly cajeroId: string;
  readonly vendedorId: string | null;
  /** null: consumidor final (se crea la primera vez). */
  readonly clienteId: string | null;
  readonly preventaId: string | null;
  readonly cotizacionId: string | null;
  readonly modalidad: ModalidadEntrega;
  readonly direccionId: string | null;
  readonly fechaEmision: Date;
  readonly fechaContable: string;
  readonly fechaVencimiento: string | null;
  readonly subtotal: string;
  readonly descuento: string;
  readonly impuestos: string;
  readonly total: string;
  readonly credito: string;
  readonly observaciones: string | null;
  readonly aprobacionDescuentoId: string | null;
  readonly aprobacionCreditoId: string | null;
  readonly lineas: readonly LineaCobro[];
  readonly pagos: readonly PagoValidado[];
}

export interface CobroRegistrado {
  readonly id: string;
  readonly documento: string;
  readonly alistamientos: readonly { readonly numero: string; readonly bodega: string }[];
}

export interface FacturaPrevia {
  readonly id: string;
  readonly documento: string;
  readonly tipo: TipoDocumentoVenta;
  readonly total: string;
  readonly cambio: string;
  readonly credito: string;
  readonly alistamientos: { numero: string; bodega: string }[];
  readonly pendientesConfirmacion: number;
}

export interface CobrosRepositorio {
  contexto(terminalId: string, usuarioId: string): Promise<ContextoCaja | null>;
  bodegasVenta(sucursalId: string): Promise<{ id: string; nombre: string; predeterminada: boolean }[]>;
  cliente(id: string): Promise<ClienteCobro | null>;
  consumidorFinal(): Promise<ClienteCobro | null>;
  saldosFavor(clienteId: string): Promise<SaldoFavorDisponible[]>;
  /** Por presentación: si se vende por peso y si es kit. */
  presentaciones(ids: readonly string[]): Promise<Map<string, { pesable: boolean; esKit: boolean }>>;
  /** La misma operación ya se facturó (reintento de la caja). */
  porOperacion(operacionId: string): Promise<FacturaPrevia | null>;
  /**
   * En una sola transacción: numera, descarga el Kardex a custodia (con bloqueo, CB-04), guarda
   * factura, líneas, custodia, pagos, cartera y alistamientos, y marca cobrada la preventa.
   */
  registrar(c: CobroNuevo, numerar: (fiscal: FiscalEscritura) => AsyncResult<NumeroAsignado, DomainError>): Promise<Result<CobroRegistrado, DomainError>>;
  detalle(id: string): Promise<(FacturaDetalle & { readonly sucursalId: string; readonly cajeroId: string; readonly vendedorId: string | null }) | null>;
  ventasTurno(turnoId: string): Promise<VentasTurno>;
  eventoCarrito(e: EventoCarritoEntrada & { readonly terminalId: string; readonly usuarioId: string; readonly turnoId: string | null }): Promise<Result<true, DomainError>>;
  confirmaciones(estado: 'PENDIENTE' | 'TODAS', sucursales: readonly string[] | null): Promise<PagoPorConfirmar[]>;
  pagoParaConfirmar(id: string): Promise<{
    readonly id: string;
    readonly sucursalId: string;
    readonly cajeroId: string;
    readonly estado: string;
    readonly banco: string;
    readonly referencia: string;
    readonly documento: string;
    readonly valor: string;
  } | null>;
  decidir(id: string, usuarioId: string, d: DecisionConfirmacionValidada, ahora: Date): Promise<Result<true, DomainError>>;
}