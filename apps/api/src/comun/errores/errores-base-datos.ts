import { codigoDesdePostgres, domainError, type DomainError } from '@nohemi/domain-core';

interface CausaAdaptador {
  readonly originalCode?: string;
  readonly originalMessage?: string;
}

/** Extrae el SQLSTATE y la restricción del error envuelto por el driver adapter de Prisma 7. */
export function extraerErrorPostgres(e: unknown): { sqlstate: string; restriccion?: string; mensaje: string } | null {
  if (typeof e !== 'object' || e === null) return null;
  const meta = (e as { meta?: { driverAdapterError?: { cause?: CausaAdaptador } } }).meta;
  const causa = meta?.driverAdapterError?.cause;
  if (!causa?.originalCode) return null;
  const mensaje = causa.originalMessage ?? '';
  const restriccion = /constraint "([^"]+)"/.exec(mensaje)?.[1];
  return restriccion ? { sqlstate: causa.originalCode, restriccion, mensaje } : { sqlstate: causa.originalCode, mensaje };
}

/**
 * Traduce errores de PostgreSQL a errores de dominio. Los mensajes de los triggers
 * NH (redactados para el usuario) se conservan; jamás se expone `detail` (contiene filas).
 */
export function traducirErrorBaseDatos(e: unknown): DomainError | null {
  const pg = extraerErrorPostgres(e);
  if (!pg) return null;
  const codigo = codigoDesdePostgres(pg.sqlstate, pg.restriccion);
  if (codigo) {
    const mensaje = pg.sqlstate.startsWith('NH') ? pg.mensaje : 'La operación viola una regla de integridad del negocio';
    return domainError(codigo, mensaje, pg.restriccion ? { restriccion: pg.restriccion } : undefined);
  }
  if (pg.sqlstate === '23505') return domainError('VALIDACION', 'El registro ya existe', pg.restriccion ? { restriccion: pg.restriccion } : undefined);
  if (pg.sqlstate === '23514') return domainError('VALIDACION', 'Los datos no cumplen una regla de validación', pg.restriccion ? { restriccion: pg.restriccion } : undefined);
  if (pg.sqlstate === '42501') return domainError('PROHIBIDO', 'Operación no permitida para el rol de la aplicación');
  return null;
}