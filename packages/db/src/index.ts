import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client';

export * from './generated/prisma/client';
export { sembrarSeguridad, type OpcionesSemilla, type ResumenSemilla } from './semilla/seguridad';
export { sembrarEstructuraBase, type ResumenEstructura } from './semilla/estructura';
export { IMPUESTOS_IVA, UNIDADES_BASE, sembrarCatalogoBase, type ResumenCatalogo } from './semilla/catalogo';
export * as MatrizRbac from './semilla/matriz-rbac';

export interface OpcionesConexion {
  /** Cadena del rol de aplicación `nohemi_app` (NUNCA el rol propietario). */
  readonly connectionString: string;
  /** Conexiones máximas del pool por instancia de API (30 estaciones ⇒ ~10 por réplica con 3 réplicas). */
  readonly maxConexiones?: number;
  /** Tiempo máximo de una sentencia; protege el pool ante consultas patológicas. */
  readonly statementTimeoutMs?: number;
}

/**
 * Fábrica del cliente Prisma 7 con driver adapter `pg`. Solo los adaptadores de
 * infraestructura (repositorios) la usan; el dominio no conoce Prisma.
 */
export function crearPrismaClient(o: OpcionesConexion): PrismaClient {
  const adapter = new PrismaPg({
    connectionString: o.connectionString,
    max: o.maxConexiones ?? 10,
    statement_timeout: o.statementTimeoutMs ?? 5000,
    application_name: 'nohemi-api',
  });
  return new PrismaClient({ adapter });
}