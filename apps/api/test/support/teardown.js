/**
 * Al terminar las pruebas, los usuarios que crearon las e2e («Prueba CAJERO», «Prueba
 * VENDEDOR»…) quedan inactivos para que no aparezcan en los selectores de la aplicación
 * (vendedor asignado, cajeros…). Nunca se borran: la bitácora los referencia.
 */
require('dotenv/config');
const { crearPrismaClient } = require('@nohemi/db');

module.exports = async function inactivarUsuariosDePrueba() {
  if (!process.env.DATABASE_URL) return;
  const prisma = crearPrismaClient({ connectionString: process.env.DATABASE_URL });
  try {
    await prisma.$executeRaw`
      UPDATE "usuario" SET "estado" = 'INACTIVO'
      WHERE "estado" = 'ACTIVO'
        AND ("nombre_completo" LIKE 'Prueba %' OR "nombre_completo" = 'Usuario con clave temporal')
        AND "username" ~ '^[a-z0-9]{2,6}_[0-9a-f]{8}$'`;
  } catch {
    // Sin base de datos (solo pruebas unitarias): no hay nada que limpiar
  } finally {
    await prisma.$disconnect();
  }
};