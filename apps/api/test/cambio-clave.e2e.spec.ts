/**
 * E2E · Contraseña inicial obligatoria y cambio de clave (RNF-03) sobre PostgreSQL y Redis reales.
 */
import { randomUUID } from 'node:crypto';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { crearPrismaClient, type PrismaClient } from '@nohemi/db';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/app.setup';
import { Argon2Hasher } from '../src/modulos/identidad/infraestructura/argon2.hasher';

const ORIGEN = { origin: 'http://localhost:3000' };
const INICIAL = 'Inicial#Temporal2026';
const NUEVA = 'Ferreteria#Nueva2026';

let app: NestFastifyApplication;
let prisma: PrismaClient;

async function usuarioConClaveTemporal(): Promise<string> {
  const username = `temp_${randomUUID().slice(0, 8)}`;
  const rol = await prisma.rol.findUniqueOrThrow({ where: { codigo: 'ADMIN' } });
  await prisma.usuario.create({
    data: {
      username,
      nombre_completo: 'Usuario con clave temporal',
      password_hash: await new Argon2Hasher().generar(INICIAL),
      debe_cambiar_clave: true,
      usuario_rol_usuario: { create: { rol_id: rol.id } },
    },
  });
  return username;
}

const login = (username: string, password: string) =>
  app.inject({ method: 'POST', url: '/api/v1/auth/login', headers: ORIGEN, payload: { username, password } });
const cookieDe = (r: { cookies: { name: string; value: string }[] }) => ({
  nh_sesion: r.cookies.find((c) => c.name === 'nh_sesion')?.value ?? '',
});
const cambiar = (cookies: Record<string, string>, payload: Record<string, string>) =>
  app.inject({ method: 'POST', url: '/api/v1/auth/cambiar-clave', headers: ORIGEN, cookies, payload });

beforeAll(async () => {
  const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = modulo.createNestApplication<NestFastifyApplication>(new FastifyAdapter({ genReqId: () => randomUUID() }));
  await configurarApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  prisma = crearPrismaClient({ connectionString: process.env.DATABASE_URL as string });
});

afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe('Contraseña inicial obligatoria', () => {
  it('con clave temporal solo permite consultar la sesión, salir y cambiar la clave', async () => {
    const r = await login(await usuarioConClaveTemporal(), INICIAL);
    expect(r.statusCode).toBe(200);
    expect(r.json().usuario.debeCambiarClave).toBe(true);
    const c = cookieDe(r);

    const roles = await app.inject({ method: 'GET', url: '/api/v1/seguridad/roles', cookies: c });
    expect(roles.statusCode).toBe(403);
    expect(roles.json().codigo).toBe('CAMBIO_CLAVE_REQUERIDO');
    expect((await app.inject({ method: 'GET', url: '/api/v1/auth/sesion', cookies: c })).statusCode).toBe(200);
  });

  it('valida la clave actual y la política antes de cambiar', async () => {
    const u = await usuarioConClaveTemporal();
    const c = cookieDe(await login(u, INICIAL));

    const mala = await cambiar(c, { actual: 'otra', nueva: NUEVA, confirmacion: NUEVA });
    expect(mala.statusCode).toBe(401);
    expect(mala.json().codigo).toBe('CREDENCIALES_INVALIDAS');

    const debil = await cambiar(c, { actual: INICIAL, nueva: 'corta', confirmacion: 'otra' });
    expect(debil.statusCode).toBe(400);
    expect(debil.json().campos.map((x: { ruta: string }) => x.ruta)).toEqual(expect.arrayContaining(['nueva']));

    const conUsuario = `${u.toUpperCase()}#Clave2026`;
    const r = await cambiar(c, { actual: INICIAL, nueva: conUsuario, confirmacion: conUsuario });
    expect(r.statusCode).toBe(400);
    expect(r.json().mensaje).toContain('nombre de usuario');
  });

  it('cambia la clave, revoca TODAS las sesiones y libera el acceso con la nueva', async () => {
    const u = await usuarioConClaveTemporal();
    const c1 = cookieDe(await login(u, INICIAL));
    const c2 = cookieDe(await login(u, INICIAL)); // otra terminal

    const r = await cambiar(c1, { actual: INICIAL, nueva: NUEVA, confirmacion: NUEVA });
    expect(r.statusCode).toBe(204);
    for (const c of [c1, c2]) expect((await app.inject({ method: 'GET', url: '/api/v1/auth/sesion', cookies: c })).statusCode).toBe(401);

    expect((await login(u, INICIAL)).statusCode).toBe(401);
    const nueva = await login(u, NUEVA);
    expect(nueva.statusCode).toBe(200);
    expect(nueva.json().usuario.debeCambiarClave).toBe(false);
    expect((await app.inject({ method: 'GET', url: '/api/v1/seguridad/roles', cookies: cookieDe(nueva) })).statusCode).toBe(200);

    const usuario = await prisma.usuario.findUniqueOrThrow({ where: { username: u } });
    expect(usuario.password_cambiado_en).not.toBeNull();
    const eventos = await prisma.eventoAuditoria.findMany({ where: { usuario_id: usuario.id }, orderBy: { secuencia: 'asc' } });
    expect(eventos.map((e) => e.accion)).toContain('CAMBIO_CLAVE');
  });
});