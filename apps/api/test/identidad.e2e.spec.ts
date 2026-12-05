/**
 * E2E del Módulo 1 sobre PostgreSQL y Redis REALES (requiere migraciones y semilla aplicadas).
 */
import { randomUUID } from 'node:crypto';
import { Controller, Get, Module } from '@nestjs/common';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { crearPrismaClient, type PrismaClient } from '@nohemi/db';
import Redis from 'ioredis';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/app.setup';
import { RELOJ, type Reloj } from '../src/comun/tiempo/reloj';
import { Argon2Hasher } from '../src/modulos/identidad/infraestructura/argon2.hasher';
import { RedisAlmacenSesiones, huellaToken } from '../src/modulos/identidad/infraestructura/redis-sesiones.almacen';
import { Enmascarar, RequierePermiso } from '../src/modulos/identidad/interfaz/decoradores';

/** Controlador exclusivo de pruebas para verificar @Enmascarar. */
@Controller('prueba')
class PruebaController {
  @Get('producto')
  @RequierePermiso('catalogo:leer')
  @Enmascarar({ 'campo:ver_costos': ['cpp', 'costo_ultimo'], 'campo:ver_margenes': ['margen_pct'] })
  producto() {
    return { sku: 'TUB-PVC-12', nombre: 'Tubo PVC 1/2"', precio: 12500, cpp: 8100, costo_ultimo: 8300, margen_pct: 35.2 };
  }
}
@Module({ imports: [AppModule], controllers: [PruebaController] })
class ModuloPrueba {}

const ORIGEN = { origin: 'http://localhost:3000' };
const CLAVE = 'ClaveDePrueba#2026';
const sfx = () => randomUUID().slice(0, 8);

let app: NestFastifyApplication;
let prisma: PrismaClient;
let redis: Redis;
const reloj: Reloj & { desfaseMs: number } = { desfaseMs: 0, ahora: (): Date => new Date(Date.now() + reloj.desfaseMs) };

async function crearUsuario(roles: string[], extra: { estado?: 'ACTIVO' | 'BLOQUEADO' } = {}): Promise<string> {
  const username = `e2e_${sfx()}`;
  const ids = await prisma.rol.findMany({ where: { codigo: { in: roles } }, select: { id: true } });
  await prisma.usuario.create({
    data: {
      username,
      nombre_completo: `Prueba ${roles.join('+')}`,
      password_hash: await new Argon2Hasher().generar(CLAVE),
      estado: extra.estado ?? 'ACTIVO',
      debe_cambiar_clave: false,
      usuario_rol_usuario: { create: ids.map((r) => ({ rol_id: r.id })) },
    },
  });
  return username;
}

const login = (username: string, password = CLAVE, terminal?: string) =>
  app.inject({ method: 'POST', url: '/api/v1/auth/login', headers: ORIGEN, payload: { username, password, ...(terminal ? { terminal } : {}) } });

const cookieDe = (r: { cookies: { name: string; value: string }[] }) => {
  const c = r.cookies.find((x) => x.name === 'nh_sesion');
  if (!c) throw new Error('Sin cookie de sesión');
  return { nh_sesion: c.value };
};

beforeAll(async () => {
  const modulo = await Test.createTestingModule({ imports: [ModuloPrueba] })
    .overrideProvider(RELOJ)
    .useValue(reloj)
    .compile();
  app = modulo.createNestApplication<NestFastifyApplication>(new FastifyAdapter({ genReqId: () => randomUUID() }));
  await configurarApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  prisma = crearPrismaClient({ connectionString: process.env.DATABASE_URL as string });
  redis = new Redis(process.env.REDIS_URL as string);
});

afterAll(async () => {
  // Sedes y cajas de prueba quedan inactivas: no deben aparecer en las pantallas de desarrollo
  await prisma.terminal.updateMany({ where: { sucursal: { nombre: 'Sede Norte' } }, data: { estado: 'INACTIVO' } });
  await prisma.sucursal.updateMany({ where: { nombre: 'Sede Norte' }, data: { estado: 'INACTIVO' } });
  await app.close();
  await prisma.$disconnect();
  redis.disconnect();
});

afterEach(() => {
  reloj.desfaseMs = 0;
});

describe('Salud', () => {
  it('reporta PostgreSQL y Redis', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/v1/salud' });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ estado: 'ok', servicio: 'nohemi-api' });
  });
});

describe('Login, sesión y logout', () => {
  it('ciclo completo con cookie httpOnly SameSite=Strict y auditoría', async () => {
    const u = await crearUsuario(['CAJERO']);
    const r = await login(u.toUpperCase());
    expect(r.statusCode).toBe(200);
    const c = r.cookies.find((x) => x.name === 'nh_sesion');
    expect(c).toMatchObject({ httpOnly: true, sameSite: 'Strict', path: '/' });
    expect(r.json()).toMatchObject({ roles: ['CAJERO'], capacidades: [] });
    expect(r.json().permisos).toMatchObject({ 'caja:crear': 'GLOBAL', 'catalogo:leer': 'PROPIO' });

    const s = await app.inject({ method: 'GET', url: '/api/v1/auth/sesion', cookies: cookieDe(r) });
    expect(s.statusCode).toBe(200);
    expect(s.json().usuario.username).toBe(u);

    const out = await app.inject({ method: 'POST', url: '/api/v1/auth/logout', headers: ORIGEN, cookies: cookieDe(r) });
    expect(out.statusCode).toBe(204);
    expect((await app.inject({ method: 'GET', url: '/api/v1/auth/sesion', cookies: cookieDe(r) })).statusCode).toBe(401);

    const usuario = await prisma.usuario.findUniqueOrThrow({ where: { username: u } });
    const eventos = await prisma.eventoAuditoria.findMany({ where: { usuario_id: usuario.id }, orderBy: { secuencia: 'asc' } });
    expect(eventos.map((e) => e.accion)).toEqual(['LOGIN', 'LOGOUT']);
  });

  it('rechaza peticiones que cambian estado sin origen autorizado (CSRF)', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/v1/auth/login', headers: { origin: 'https://malicioso.example' }, payload: { username: 'admin', password: 'x' } });
    expect(r.statusCode).toBe(403);
    expect(r.json().codigo).toBe('ORIGEN_NO_PERMITIDO');
  });

  it('valida el cuerpo con el contrato Zod compartido', async () => {
    const r = await app.inject({ method: 'POST', url: '/api/v1/auth/login', headers: ORIGEN, payload: { username: 'a b' } });
    expect(r.statusCode).toBe(400);
    expect(r.json().campos.map((c: { ruta: string }) => c.ruta)).toEqual(['username', 'password']);
  });

  it('cuentas bloqueadas por un administrador no ingresan', async () => {
    const u = await crearUsuario(['VENDEDOR'], { estado: 'BLOQUEADO' });
    const r = await login(u);
    expect(r.statusCode).toBe(423);
  });
});

describe('Bloqueo por intentos fallidos (RNF-03)', () => {
  it('5 claves erróneas bloquean 15 minutos aun con la clave correcta; vencido el plazo vuelve a ingresar', async () => {
    const u = await crearUsuario(['VENDEDOR']);
    for (let i = 0; i < 4; i++) expect((await login(u, 'equivocada')).json().codigo).toBe('CREDENCIALES_INVALIDAS');
    expect((await login(u, 'equivocada')).statusCode).toBe(423);
    const bloqueado = await login(u);
    expect(bloqueado.statusCode).toBe(423);
    expect(bloqueado.json().detalle.minutosRestantes).toBe(15);
    reloj.desfaseMs = 16 * 60_000;
    expect((await login(u)).statusCode).toBe(200);
  });
});

describe('RBAC y enmascaramiento (matriz del SRS)', () => {
  it('el cajero no consulta la configuración de seguridad; el administrador sí', async () => {
    const caja = await login(await crearUsuario(['CAJERO']));
    const r = await app.inject({ method: 'GET', url: '/api/v1/seguridad/roles', cookies: cookieDe(caja) });
    expect(r.statusCode).toBe(403);
    expect(r.json()).toMatchObject({ codigo: 'PROHIBIDO', detalle: { permiso: 'seguridad:leer' } });

    const admin = await login(await crearUsuario(['ADMIN']));
    const roles = await app.inject({ method: 'GET', url: '/api/v1/seguridad/roles', cookies: cookieDe(admin) });
    expect(roles.statusCode).toBe(200);
    const cajero = roles.json().find((x: { codigo: string }) => x.codigo === 'CAJERO');
    expect(cajero.permisos).toContainEqual({ codigo: 'sangrias:crear', alcance: 'PROPIO' });
    expect(cajero.permisos.map((p: { codigo: string }) => p.codigo)).not.toContain('campo:ver_costos');
  });

  it('oculta costos y márgenes a quien no tiene la capacidad', async () => {
    const vendedor = await login(await crearUsuario(['VENDEDOR']));
    const v = (await app.inject({ method: 'GET', url: '/api/v1/prueba/producto', cookies: cookieDe(vendedor) })).json();
    expect(v).toEqual({ sku: 'TUB-PVC-12', nombre: 'Tubo PVC 1/2"', precio: 12500 });

    const contador = await login(await crearUsuario(['CONTADOR']));
    const c = (await app.inject({ method: 'GET', url: '/api/v1/prueba/producto', cookies: cookieDe(contador) })).json();
    expect(c).toMatchObject({ cpp: 8100, costo_ultimo: 8300, margen_pct: 35.2 });
  });

  it('la verificación de la bitácora exige auditoria:leer', async () => {
    const vendedor = await login(await crearUsuario(['VENDEDOR']));
    expect((await app.inject({ method: 'GET', url: '/api/v1/auditoria/verificacion', cookies: cookieDe(vendedor) })).statusCode).toBe(403);
    const auditor = await login(await crearUsuario(['AUDITOR']));
    const r = await app.inject({ method: 'GET', url: '/api/v1/auditoria/verificacion', cookies: cookieDe(auditor) });
    expect(r.json()).toEqual({ integra: true, primeraSecuenciaRota: null });
  });

  it('la base de datos impide asignar roles en conflicto SoD', async () => {
    const u = await crearUsuario(['BODEGUERO']);
    const usuario = await prisma.usuario.findUniqueOrThrow({ where: { username: u } });
    const admin = await prisma.rol.findUniqueOrThrow({ where: { codigo: 'ADMIN' } });
    await expect(prisma.usuarioRol.create({ data: { usuario_id: usuario.id, rol_id: admin.id } })).rejects.toMatchObject({
      meta: { driverAdapterError: { cause: { originalCode: 'NH010' } } },
    });
  });
});

describe('Horario, terminal e inactividad', () => {
  it('rechaza el ingreso fuera de la ventana horaria del rol', async () => {
    const rol = await prisma.rol.create({ data: { codigo: `HORARIO_${sfx()}`, nombre: 'Turno restringido' } });
    const manana = (new Date().getDay() + 1) % 7; // solo mañana
    await prisma.horarioAcceso.create({ data: { rol_id: rol.id, dia_semana: manana, hora_inicio: '00:00', hora_fin: '23:59' } });
    const r = await login(await crearUsuario([rol.codigo]));
    expect(r.statusCode).toBe(403);
    expect(r.json().codigo).toBe('FUERA_DE_HORARIO');
  });

  it('la sesión de caja hereda la inactividad de la terminal y expira por TTL en Redis', async () => {
    const suc = await prisma.sucursal.create({ data: { codigo: `S${sfx()}`, nombre: 'Sede Norte' } });
    const t = await prisma.terminal.create({ data: { codigo: `CAJA-${sfx()}`, nombre: 'Caja 1', tipo: 'POS', sucursal_id: suc.id, inactividad_minutos: 3 } });
    const r = await login(await crearUsuario(['CAJERO']), CLAVE, t.codigo);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ inactividadSegundos: 180, terminal: { codigo: t.codigo } });
    const ttl = await redis.ttl(`nh:sesion:${huellaToken(cookieDe(r).nh_sesion)}`);
    expect(ttl).toBeGreaterThan(170);
    expect(ttl).toBeLessThanOrEqual(180);
    expect((await login(await crearUsuario(['CAJERO']), CLAVE, 'NO-EXISTE')).json().codigo).toBe('TERMINAL_INVALIDA');
  });

  it('caducidad absoluta y revocación de todas las sesiones de un usuario', async () => {
    const almacen = new RedisAlmacenSesiones(redis, reloj);
    const base = {
      usuarioId: randomUUID(), username: 'x', nombre: 'X', esSupervisor: false, debeCambiarClave: false, roles: [], permisos: {},
      capacidades: [], sucursales: [], terminal: null, inactividadSegundos: 60, creadaEn: new Date().toISOString(),
      expiraAbsolutaEn: new Date(Date.now() + 60_000).toISOString(),
    };
    const a = await almacen.crear(base);
    expect(await almacen.obtenerYRenovar(a.token)).not.toBeNull();
    reloj.desfaseMs = 61_000;
    expect(await almacen.obtenerYRenovar(a.token)).toBeNull();
    reloj.desfaseMs = 0;
    const b = await almacen.crear(base);
    const c = await almacen.crear(base);
    expect(await almacen.revocarTodasDelUsuario(base.usuarioId)).toBe(2);
    expect(await almacen.obtenerYRenovar(b.token)).toBeNull();
    expect(await almacen.obtenerYRenovar(c.token)).toBeNull();
    await almacen.revocar('token-inexistente');
  });
});