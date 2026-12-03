import type { DomainError, Result } from '@nohemi/domain-core';

/**
 * Único punto donde un Err del dominio se convierte en excepción: el borde HTTP.
 * El filtro global la traduce a la respuesta con el estado correcto.
 */
export class ExcepcionDominio extends Error {
  constructor(readonly error: DomainError) {
    super(error.mensaje);
    this.name = 'ExcepcionDominio';
  }
}

export interface CampoInvalido {
  readonly ruta: string;
  readonly mensaje: string;
}

export class ExcepcionValidacion extends Error {
  constructor(readonly campos: readonly CampoInvalido[]) {
    super('Datos de entrada inválidos');
    this.name = 'ExcepcionValidacion';
  }
}

/** Desenvuelve un Result en un controlador: Ok ⇒ valor; Err ⇒ ExcepcionDominio. */
export function desenvolver<T>(r: Result<T, DomainError>): T {
  if (r.ok) return r.value;
  throw new ExcepcionDominio(r.error);
}