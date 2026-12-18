import { createHash } from 'node:crypto';
import { ACCIONES_SUPERVISADAS, type CodigoAccionSupervisada } from '@nohemi/contracts';
import { type DomainError, type Result, domainError, err, ok } from '@nohemi/domain-core';

/** Permiso base que habilita a un usuario como autorizador (además de su facultad específica). */
export const PERMISO_OTORGAR = 'aprobacion:otorgar';

/** Fallos consecutivos de PIN/credencial antes de bloquear al supervisor. */
export const MAX_FALLOS_PIN = 5;
export const MINUTOS_BLOQUEO_PIN = 15;

export interface Aprobador {
  readonly id: string;
  readonly esSupervisor: boolean;
  readonly permisos: readonly string[];
}

/**
 * ¿Puede este supervisor autorizar la acción solicitada por `solicitanteId`?
 *  1. Segregación de funciones: nadie se autoriza a sí mismo.
 *  2. Debe estar marcado como supervisor y tener `aprobacion:otorgar`.
 *  3. Debe tener la facultad propia de la acción (p. ej. `facturacion:anular`).
 */
export function evaluarFacultad(aprobador: Aprobador, solicitanteId: string, accion: CodigoAccionSupervisada): Result<void, DomainError> {
  if (aprobador.id === solicitanteId) {
    return err(domainError('SOD', 'No puede autorizar sus propias acciones: debe hacerlo otro supervisor'));
  }
  const definicion = ACCIONES_SUPERVISADAS[accion];
  if (!aprobador.esSupervisor || !aprobador.permisos.includes(PERMISO_OTORGAR) || !aprobador.permisos.includes(definicion.permiso)) {
    return err(
      domainError('AUTORIZACION_RECHAZADA', `El supervisor no tiene facultad para autorizar: ${definicion.titulo}`, {
        accion,
      }),
    );
  }
  return ok(undefined);
}

/** JSON canónico (claves ordenadas, recursivo): el mismo contexto produce siempre el mismo hash. */
export function jsonCanonico(valor: unknown): string {
  if (valor === null || typeof valor !== 'object') return JSON.stringify(valor) ?? 'null';
  if (Array.isArray(valor)) return `[${valor.map(jsonCanonico).join(',')}]`;
  const entradas = Object.entries(valor as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entradas.map(([k, v]) => `${JSON.stringify(k)}:${jsonCanonico(v)}`).join(',')}}`;
}

/** sha256 del payload aprobado: ata la autorización a los datos exactos de la operación. */
export const hashContexto = (contexto: Readonly<Record<string, unknown>>): string =>
  createHash('sha256').update(jsonCanonico(contexto)).digest('hex');