/**
 * Al terminar las pruebas, los usuarios que crearon las e2e («Prueba CAJERO», «Prueba
 * VENDEDOR»…) quedan inactivos para que no aparezcan en los selectores de la aplicación
 * (vendedor asignado, cajeros…), y sus preventas abiertas se anulan para que no queden en la
 * fila de cobro de la caja. Nunca se borran: la bitácora los referencia.
 */
require('dotenv/config');
const { crearPrismaClient } = require('@nohemi/db');

module.exports = async function inactivarUsuariosDePrueba() {
  if (!process.env.DATABASE_URL) return;
  const prisma = crearPrismaClient({ connectionString: process.env.DATABASE_URL });
  try {
    await prisma.$executeRaw`
      UPDATE "preventa" p SET "estado" = 'ANULADA', "anulada_en" = now(), "anulada_por_id" = p."vendedor_id",
        "motivo_anulacion" = 'Preventa de prueba automática'
      FROM "usuario" u
      WHERE u."id" = p."vendedor_id" AND p."estado" = 'ABIERTA'
        AND u."nombre_completo" LIKE 'Prueba %' AND u."username" ~ '^[a-z0-9]{2,6}_[0-9a-f]{8}$'`;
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