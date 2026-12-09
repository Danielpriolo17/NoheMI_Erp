/**
 * Semilla base: seguridad, estructura (sucursal y bodegas) y catálogo (unidades e IVA).  Uso:  pnpm --filter @nohemi/db seed
 * Requiere SEED_ADMIN_PASSWORD (mín. 12 caracteres) en packages/db/.env
 */
import 'dotenv/config';
import { hash, argon2id } from 'argon2';
import { crearPrismaClient } from '../src/index';
import { sembrarCatalogoBase } from '../src/semilla/catalogo';
import { sembrarEstructuraBase } from '../src/semilla/estructura';
import { sembrarSeguridad } from '../src/semilla/seguridad';

async function main(): Promise<void> {
  const url = process.env.DATABASE_MIGRATION_URL;
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!url) throw new Error('Falta DATABASE_MIGRATION_URL');
  if (!password || password.length < 12) throw new Error('SEED_ADMIN_PASSWORD debe tener al menos 12 caracteres');

  const prisma = crearPrismaClient({ connectionString: url });
  try {
    const resumen = await sembrarSeguridad(prisma, {
      admin: {
        username: (process.env.SEED_ADMIN_USERNAME ?? 'admin').toLowerCase(),
        nombre: process.env.SEED_ADMIN_NOMBRE ?? 'Administrador del sistema',
        passwordHash: await hash(password, { type: argon2id, memoryCost: 65536, timeCost: 3, parallelism: 1 }),
      },
    });
    console.log('Semilla de seguridad aplicada:', resumen);
    console.log('Estructura base (sucursal y bodegas):', await sembrarEstructuraBase(prisma));
    console.log('Catálogo base (unidades de medida e IVA):', await sembrarCatalogoBase(prisma));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});