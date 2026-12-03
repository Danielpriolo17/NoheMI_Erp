/** Puerto de tiempo: permite probar bloqueos, horarios y expiraciones sin esperar. */
export interface Reloj {
  ahora(): Date;
}

export const RELOJ = Symbol('RELOJ');

export const relojSistema: Reloj = { ahora: () => new Date() };