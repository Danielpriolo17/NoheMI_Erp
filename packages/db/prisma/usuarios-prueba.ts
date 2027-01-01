/**
 * Usuarios de PRUEBA para desarrollo local (nunca en producción).  Uso:
 *   pnpm --filter @nohemi/db usuarios:prueba
 * Crea o restablece:
 *   cajera1   · CAJERO                       · sin facultad de autorizar
 *   contador1 · CONTADOR + supervisor        · autoriza caja, devoluciones y cupos (no anulaciones)
 *   bodega1   · BODEGUERO                    · propone ajustes, recibe mercancía (ciega); sin costos
 *   gerente1  · ADMIN                        · segundo gerente: aprueba lo que crea `admin` (SoD)
 *   vendedor1 · VENDEDOR                     · cotiza y crea clientes; solo ve lo suyo
 *   porteria1 · PORTERO                      · valida una única vez el QR de salida; sin precios
 *   despacho1 · DESPACHADOR                  · planea rutas, confirma el cargue y liquida fletes
 *   conductor1 · CONDUCTOR                   · ve sus rutas y registra la prueba de entrega
 * Contraseña: PRUEBA_CLAVE en packages/db/.env (por defecto "Prueba#Ferre2026").
 */
import 'dotenv/config';
import { argon2id, hash } from 'argon2';
import { crearPrismaClient } from '../src/index';

const USUARIOS = [
  { username: 'cajera1', nombre: 'Cajera de prueba', rol: 'CAJERO', esSupervisor: false },
  { username: 'contador1', nombre: 'Contador de prueba', rol: 'CONTADOR', esSupervisor: true },
  { username: 'bodega1', nombre: 'Bodeguero de prueba', rol: 'BODEGUERO', esSupervisor: false },
  { username: 'gerente1', nombre: 'Gerente de prueba', rol: 'ADMIN', esSupervisor: true },
  { username: 'vendedor1', nombre: 'Vendedor de prueba', rol: 'VENDEDOR', esSupervisor: false },
  { username: 'porteria1', nombre: 'Portero de prueba', rol: 'PORTERO', esSupervisor: false },
  { username: 'despacho1', nombre: 'Despachador de prueba', rol: 'DESPACHADOR', esSupervisor: false },
  { username: 'conductor1', nombre: 'Conductor de prueba', rol: 'CONDUCTOR', esSupervisor: false },
] as const;

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') throw new Error('Los usuarios de prueba no se crean en producción');
  const url = process.env.DATABASE_MIGRATION_URL;
  if (!url) throw new Error('Falta DATABASE_MIGRATION_URL');
  const clave = process.env.PRUEBA_CLAVE ?? 'Prueba#Ferre2026';
  if (clave.length < 12) throw new Error('PRUEBA_CLAVE debe tener al menos 12 caracteres');

  const prisma = crearPrismaClient({ connectionString: url });
  try {
    const passwordHash = await hash(clave, { type: argon2id, memoryCost: 65536, timeCost: 3, parallelism: 1 });
    for (const u of USUARIOS) {
      const rol = await prisma.rol.findUniqueOrThrow({ where: { codigo: u.rol }, select: { id: true } });
      const datos = {
        nombre_completo: u.nombre,
        password_hash: passwordHash,
        es_supervisor: u.esSupervisor,
        estado: 'ACTIVO' as const,
        debe_cambiar_clave: false,
        intentos_fallidos: 0,
        bloqueado_hasta: null,
      };
      const usuario = await prisma.usuario.upsert({
        where: { username: u.username },
        update: datos,
        create: { username: u.username, ...datos },
        select: { id: true },
      });
      await prisma.usuarioRol.upsert({
        where: { usuario_id_rol_id: { usuario_id: usuario.id, rol_id: rol.id } },
        update: {},
        create: { usuario_id: usuario.id, rol_id: rol.id },
      });
      console.log(`✔ ${u.username.padEnd(10)} ${u.rol}${u.esSupervisor ? ' + supervisor' : ''}`);
    }
    console.log(`Contraseña de todos: ${process.env.PRUEBA_CLAVE ? '(la de PRUEBA_CLAVE)' : clave}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e: unknown) => {
  console.error(e);
  process.exit(1);
});