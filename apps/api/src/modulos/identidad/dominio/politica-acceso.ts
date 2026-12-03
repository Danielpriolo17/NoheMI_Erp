import { type DomainError, type Result, domainError, err, ok } from '@nohemi/domain-core';

/** RF-01 / RNF-03: bloqueo temporal tras intentos fallidos consecutivos. */
export const MAX_INTENTOS_FALLIDOS = 5;
export const MINUTOS_BLOQUEO = 15;

export type EstadoUsuario = 'ACTIVO' | 'BLOQUEADO' | 'INACTIVO';

export interface EstadoCuenta {
  readonly estado: EstadoUsuario;
  readonly intentosFallidos: number;
  readonly bloqueadoHasta: Date | null;
}

/** La cuenta puede autenticarse ahora mismo? (antes de verificar la contraseña) */
export function verificarCuentaHabilitada(c: EstadoCuenta, ahora: Date): Result<void, DomainError> {
  if (c.estado === 'INACTIVO') return err(domainError('CREDENCIALES_INVALIDAS', 'Usuario o contraseña incorrectos'));
  if (c.estado === 'BLOQUEADO') {
    return err(domainError('CUENTA_BLOQUEADA', 'La cuenta está bloqueada por un administrador'));
  }
  if (c.bloqueadoHasta && c.bloqueadoHasta > ahora) {
    const minutos = Math.ceil((c.bloqueadoHasta.getTime() - ahora.getTime()) / 60_000);
    return err(
      domainError('CUENTA_BLOQUEADA', `Cuenta bloqueada temporalmente por intentos fallidos. Intente en ${minutos} min`, {
        minutosRestantes: minutos,
      }),
    );
  }
  return ok(undefined);
}

export interface ResultadoIntentoFallido {
  readonly intentosFallidos: number;
  readonly bloqueadoHasta: Date | null;
  readonly bloqueadaAhora: boolean;
}

/** Registra un fallo: al llegar al máximo bloquea MINUTOS_BLOQUEO y reinicia el contador. */
export function registrarIntentoFallido(c: EstadoCuenta, ahora: Date): ResultadoIntentoFallido {
  // Un bloqueo vencido no arrastra intentos previos
  const previos = c.bloqueadoHasta && c.bloqueadoHasta <= ahora ? 0 : c.intentosFallidos;
  const intentos = previos + 1;
  if (intentos >= MAX_INTENTOS_FALLIDOS) {
    return { intentosFallidos: 0, bloqueadoHasta: new Date(ahora.getTime() + MINUTOS_BLOQUEO * 60_000), bloqueadaAhora: true };
  }
  return { intentosFallidos: intentos, bloqueadoHasta: null, bloqueadaAhora: false };
}

export interface VentanaHoraria {
  /** 0 = domingo … 6 = sábado */
  readonly diaSemana: number;
  /** "HH:MM" en la zona horaria de la empresa */
  readonly inicio: string;
  readonly fin: string;
}

const DIAS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** Día de la semana y hora local "HH:MM" en una zona IANA. */
export function horaLocal(ahora: Date, zona: string): { diaSemana: number; hhmm: string } {
  const partes = new Intl.DateTimeFormat('en-US', {
    timeZone: zona,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(ahora);
  const valor = (t: Intl.DateTimeFormatPartTypes) => partes.find((p) => p.type === t)?.value ?? '';
  return { diaSemana: DIAS[valor('weekday')] ?? 0, hhmm: `${valor('hour')}:${valor('minute')}` };
}

/**
 * RF-01: sesiones restringidas por horario. Cada rol del usuario aporta sus
 * ventanas; un rol sin ventanas configuradas no restringe. Basta con que UN
 * rol permita el acceso en este instante.
 */
export function dentroDeHorario(ventanasPorRol: readonly (readonly VentanaHoraria[])[], ahora: Date, zona: string): boolean {
  if (ventanasPorRol.length === 0 || ventanasPorRol.some((v) => v.length === 0)) return true;
  const { diaSemana, hhmm } = horaLocal(ahora, zona);
  return ventanasPorRol.some((ventanas) => ventanas.some((v) => v.diaSemana === diaSemana && v.inicio <= hhmm && hhmm < v.fin));
}