import type { AlcanceConsecutivo, EstadoRegistro, TipoDocumento } from '@nohemi/contracts';
import type { Candidato, ConsecutivoBloqueado, Rango, ResolucionExistente, ResolucionParaConsecutivo } from '../dominio/numeracion';

export interface Referencia {
  readonly id: string;
  readonly codigo: string;
  readonly nombre: string;
}

export interface FilaResolucion extends Rango {
  readonly id: string;
  readonly tipoDocumento: TipoDocumento;
  readonly numeroResolucion: string;
  readonly prefijo: string;
  readonly vigenteDesde: string;
  readonly vigenteHasta: string;
  readonly esContingencia: boolean;
  readonly estado: EstadoRegistro;
  /** Suma de números emitidos en sus consecutivos. */
  readonly usados: number;
  readonly consecutivos: number;
}

export interface FilaConsecutivo extends Rango {
  readonly id: string;
  readonly tipoDocumento: TipoDocumento;
  readonly prefijo: string;
  readonly resolucion: (Rango & { readonly id: string; readonly numero: string; readonly vigenteHasta: string }) | null;
  readonly alcance: AlcanceConsecutivo;
  readonly sucursal: Referencia | null;
  readonly terminal: Referencia | null;
  readonly siguiente: number;
  readonly estado: EstadoRegistro;
}

export interface FiscalLectura {
  listarResoluciones(): Promise<FilaResolucion[]>;
  listarConsecutivos(): Promise<FilaConsecutivo[]>;
}

export interface DatosResolucion extends Rango {
  readonly tipoDocumento: TipoDocumento;
  readonly numeroResolucion: string;
  readonly prefijo: string;
  readonly vigenteDesde: string;
  readonly vigenteHasta: string;
  readonly esContingencia: boolean;
}

export interface DatosConsecutivo extends Rango {
  readonly tipoDocumento: TipoDocumento;
  readonly prefijo: string;
  readonly resolucionId: string | null;
  readonly sucursalId: string | null;
  readonly terminalId: string | null;
  readonly siguiente: number;
}

export interface Alcance {
  readonly tipo: AlcanceConsecutivo;
  readonly sucursalId: string | null;
  readonly terminalId: string | null;
}

/** Operaciones dentro de una transacción (ver UnidadTrabajoFiscal). */
export interface FiscalEscritura {
  resolucionesConPrefijo(prefijo: string): Promise<ResolucionExistente[]>;
  crearResolucion(d: DatosResolucion): Promise<{ id: string }>;
  buscarResolucion(id: string): Promise<(ResolucionParaConsecutivo & { readonly id: string }) | null>;
  rangosConPrefijo(prefijo: string, excluirId?: string): Promise<Rango[]>;
  contarActivosMismoAlcance(tipo: TipoDocumento, alcance: Alcance, excluirId?: string): Promise<number>;
  buscarTerminal(id: string): Promise<{ readonly id: string; readonly codigo: string; readonly sucursalId: string; readonly activa: boolean } | null>;
  buscarSucursal(id: string): Promise<{ readonly id: string; readonly activa: boolean } | null>;
  crearConsecutivo(d: DatosConsecutivo): Promise<{ id: string }>;
  buscarConsecutivo(id: string): Promise<{ readonly id: string; readonly tipoDocumento: TipoDocumento; readonly prefijo: string; readonly estado: EstadoRegistro; readonly alcance: Alcance } | null>;
  cambiarEstadoResolucion(id: string, estado: EstadoRegistro): Promise<boolean>;
  cambiarEstadoConsecutivo(id: string, estado: EstadoRegistro): Promise<void>;
  // — Emisión de números (la usa la facturación, dentro de su propia transacción) —
  candidatos(tipo: TipoDocumento): Promise<Candidato[]>;
  /** SELECT … FOR UPDATE: serializa a los emisores concurrentes del mismo consecutivo. */
  bloquearConsecutivo(id: string): Promise<(ConsecutivoBloqueado & { readonly id: string; readonly prefijo: string }) | null>;
  avanzar(id: string, marcarAlerta85: boolean): Promise<void>;
}

/**
 * Ejecuta `fn` en una transacción. Con `claveBloqueo` toma además un bloqueo de
 * aplicación (pg_advisory_xact_lock) que serializa las altas que comparten la clave.
 */
export interface UnidadTrabajoFiscal {
  ejecutar<T>(claveBloqueo: string | null, fn: (repo: FiscalEscritura) => Promise<T>): Promise<T>;
}

export const FISCAL_LECTURA = Symbol('FISCAL_LECTURA');
export const UNIDAD_TRABAJO_FISCAL = Symbol('UNIDAD_TRABAJO_FISCAL');