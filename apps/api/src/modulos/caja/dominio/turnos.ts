/**
 * RF-18 · Reglas de apertura del turno de caja: solo en una terminal POS activa, un turno por
 * terminal y por cajero, y la base inicial dentro del tope parametrizado. Funciones puras.
 */
import { type DomainError, type Result, dec, dinero, domainError, err, ok } from '@nohemi/domain-core';

export interface TerminalCaja {
  readonly id: string;
  readonly codigo: string;
  readonly nombre: string;
  readonly tipo: string;
  readonly activa: boolean;
  readonly sucursalId: string;
  readonly sucursal: string;
}

export interface TurnoVigente {
  readonly id: string;
  readonly cajeroId: string;
  readonly terminalCodigo: string;
  readonly abiertoEn: Date;
}

export interface Apertura {
  readonly puede: boolean;
  readonly motivo: string | null;
}

/** ¿Puede este usuario abrir turno en esta terminal ahora? */
export function evaluarApertura(c: {
  readonly terminal: TerminalCaja | null;
  readonly operaSucursal: boolean;
  readonly turnoTerminal: TurnoVigente | null;
  readonly turnoCajero: TurnoVigente | null;
  readonly puedeCrear: boolean;
}): Apertura {
  const no = (motivo: string): Apertura => ({ puede: false, motivo });
  if (!c.puedeCrear) return no('Su rol no abre turnos de caja');
  if (!c.terminal) return no('Inicie sesión desde una terminal POS para abrir turno');
  if (c.terminal.tipo !== 'POS') return no(`${c.terminal.codigo} no es una terminal POS`);
  if (!c.terminal.activa) return no(`La terminal ${c.terminal.codigo} está inactiva`);
  if (!c.operaSucursal) return no('No opera en la sede de esta terminal');
  if (c.turnoTerminal) return no(`La terminal ${c.terminal.codigo} ya tiene un turno sin cerrar`);
  if (c.turnoCajero) return no(`Tiene un turno sin cerrar en la terminal ${c.turnoCajero.terminalCodigo}`);
  return { puede: true, motivo: null };
}

/** La base debe ser un valor en pesos entre 0 y el tope de la empresa. */
export function validarBase(base: string, maxima: string): Result<string, DomainError> {
  const b = dinero(dec(base));
  if (b.isNegative()) return err(domainError('VALIDACION', 'La base no puede ser negativa', { campo: 'baseInicial' }));
  if (b.gt(dec(maxima))) {
    return err(domainError('VALIDACION', `La base supera el máximo permitido de $${dec(maxima).toFixed(0)}`, { campo: 'baseInicial' }));
  }
  return ok(b.toFixed(2));
}

/** Parámetro en pesos: número o texto numérico ≥ 0; si no, el valor por defecto. */
export function parametroDinero(valor: unknown, porDefecto: string): string {
  const n = typeof valor === 'number' ? valor : typeof valor === 'string' ? Number(valor) : Number.NaN;
  return Number.isFinite(n) && n >= 0 ? dinero(dec(n)).toFixed(2) : dec(porDefecto).toFixed(2);
}