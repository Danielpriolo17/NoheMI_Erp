import type { TurnoCaja } from '@nohemi/contracts';
import type { DomainError, Result } from '@nohemi/domain-core';
import type { TerminalCaja, TurnoVigente } from '../dominios/turnos';

export const TURNOS = Symbol('TURNOS');

export interface NuevoTurno {
  readonly terminalId: string;
  readonly sucursalId: string;
  readonly cajeroId: string;
  readonly baseInicial: string;
  readonly baseEntregadaPorId: string;
  readonly aprobacionId: string;
  readonly observaciones: string | null;
}

export interface TurnosRepositorio {
  terminal(id: string): Promise<TerminalCaja | null>;
  /** Turno ABIERTO o EN_ARQUEO de la terminal. */
  turnoDeTerminal(terminalId: string): Promise<TurnoCaja | null>;
  /** Turno sin cerrar del cajero, en cualquier terminal. */
  turnoDeCajero(usuarioId: string): Promise<TurnoVigente | null>;
  parametros(): Promise<{ baseSugerida: unknown; baseMaxima: unknown }>;
  abrir(t: NuevoTurno): Promise<Result<TurnoCaja, DomainError>>;
}