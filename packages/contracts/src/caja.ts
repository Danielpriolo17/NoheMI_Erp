/**
 * Contratos de Caja (RF-18): apertura del turno con base inicial entregada por un supervisor que
 * se identifica en la misma caja. Sin turno abierto la terminal no factura ni recibe pagos.
 */
import { z } from 'zod';

const Dinero = z
  .string()
  .trim()
  .regex(/^\d{1,13}(\.\d{1,2})?$/, 'Valor en pesos con hasta 2 decimales (use punto)');

export const EstadoTurnoCaja = z.enum(['ABIERTO', 'EN_ARQUEO', 'CERRADO']);
export type EstadoTurnoCaja = z.infer<typeof EstadoTurnoCaja>;

/** POST /caja/turno — la autorización «caja:entregar_base» se pide con `contextoAperturaTurno`. */
export const AperturaTurno = z.object({
  baseInicial: Dinero,
  aprobacionId: z.uuid({ error: 'Falta la autorización del supervisor que entrega la base' }),
  observaciones: z
    .string()
    .trim()
    .max(250, 'Máximo 250 caracteres')
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .default(null),
});
export type AperturaTurno = z.input<typeof AperturaTurno>;
export type AperturaTurnoValidada = z.output<typeof AperturaTurno>;

/** Lo que aprueba el supervisor: esta terminal y esta base exacta. */
export const contextoAperturaTurno = (terminalId: string, baseInicial: string) => ({ terminalId, baseInicial: Number(baseInicial).toFixed(2) });

const Persona = z.object({ id: z.uuid(), nombre: z.string() });

export const TurnoCaja = z.object({
  id: z.uuid(),
  estado: EstadoTurnoCaja,
  terminal: z.object({ id: z.uuid(), codigo: z.string(), nombre: z.string() }),
  sucursal: z.object({ id: z.uuid(), nombre: z.string() }),
  cajero: Persona,
  baseInicial: z.string(),
  baseEntregadaPor: Persona,
  observaciones: z.string().nullable(),
  abiertoEn: z.iso.datetime(),
});
export type TurnoCaja = z.infer<typeof TurnoCaja>;

/** GET /caja/turno — la caja de esta sesión: terminal, turno vigente y si puede abrir. */
export const EstadoCaja = z.object({
  terminal: z
    .object({ id: z.uuid(), codigo: z.string(), nombre: z.string(), tipo: z.string(), sucursal: z.object({ id: z.uuid(), nombre: z.string() }) })
    .nullable(),
  /** Turno ABIERTO o EN_ARQUEO de esta terminal (sea o no del usuario). */
  turno: TurnoCaja.nullable(),
  /** El turno es del usuario de la sesión: puede facturar en él. */
  esPropio: z.boolean(),
  /** Turno del usuario abierto en OTRA terminal (debe cerrarlo antes de abrir aquí). */
  turnoEnOtraTerminal: z.object({ terminal: z.string(), abiertoEn: z.iso.datetime() }).nullable(),
  puedeAbrir: z.boolean(),
  /** Por qué no puede abrir (null si puede o si ya hay turno). */
  motivo: z.string().nullable(),
  baseSugerida: z.string(),
  baseMaxima: z.string(),
});
export type EstadoCaja = z.infer<typeof EstadoCaja>;