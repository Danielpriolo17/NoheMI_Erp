/**
 * E2E · RF-01 Autorizaciones de supervisor "en caliente" con PIN dinámico (TOTP)
 * sobre PostgreSQL y Redis reales.
 */
import { randomUUID } from 'node:crypto';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { crearPrismaClient, type PrismaClient } from '@nohemi/db';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/app.setup';
import { ConsumirAprobacion } from '../src/modulos/autorizacion/aplicacion/consumir-aprobacion';
import { hashContexto } from '../src/modulos/autorizacion/dominio/aprobacion';
import { base32Decodificar, generarCodigo, pasoDe } from '../src/modulos/autorizacion/dominio/totp';
import { Argon2Hasher } from '../src/modulos/identidad/infraestructura/argon2.hasher';

const ORIGEN = { origin: 'http://localhost:3000' };
const CLAVE = 'ClaveDePrueba#2026';

let app: NestFastifyApplication;
let prisma: PrismaClient;

type Cookies = Record<string, string>;
interface Usuario {
  readonly id: string;
  readonly username: string;
  readonly cookies: Cookies;
}

async function crearUsuario(rol: string, esSupervisor: boolean): Promise<Usuario> {
  const username = `aut_${randomUUID().slice(0, 8)}`;
  const r = await prisma.rol.findUniqueOrThrow({ where: { codigo: rol } });
  const u = await prisma.usuario.create({
    data: {
      username,
      nombre_completo: `Prueba ${rol}`,
      password_hash: await new Argon2Hasher().generar(CLAVE),
      es_supervisor: esSupervisor,
      debe_cambiar_clave: false,
      usuario_rol_usuario: { create: { rol_id: r.id } },
    },
  });
  const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', headers: ORIGEN, payload: { username, password: CLAVE } });
  const cookie = login.cookies.find((c) => c.name === 'nh_sesion');
  if (!cookie) throw new Error('Login fallido en la preparación');
  return { id: u.id, username, cookies: { nh_sesion: cookie.value } };
}

const post = (u: Usuario, url: string, payload: object) => app.inject({ method: 'POST', url: `/api/v1${url}`, headers: ORIGEN, cookies: u.cookies, payload });
const get = (u: Usuario, url: string) => app.inject({ method: 'GET', url: `/api/v1${url}`, cookies: u.cookies });
const codigoActual = (secreto: string, desfasePasos = 0) => generarCodigo(base32Decodificar(secreto), pasoDe(new Date()) + desfasePasos);

/** Inscribe el PIN dinámico y devuelve el secreto Base32. */
async function inscribir(u: Usuario): Promise<string> {
  const ini = await post(u, '/auth/totp/inscripcion', { clave: CLAVE });
  expect(ini.statusCode).toBe(200);
  const { secreto } = ini.json() as { secreto: string };
  expect((await post(u, '/auth/totp/confirmar', { codigo: codigoActual(secreto) })).statusCode).toBe(204);
  return secreto;
}

const solicitud = (supervisor: string, credencial: string, extra: Record<string, unknown> = {}) => ({
  accion: 'factura:anular',
  recursoTipo: 'factura',
  recursoId: 'FE-1001',
  contexto: { total: 125000, lineas: 3 },
  motivo: 'Cliente desistió de la compra',
  supervisor,
  metodo: 'TOTP',
  credencial,
  ...extra,
});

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

describe('Inscripción del PIN dinámico (TOTP)', () => {
  it('exige la contraseña, confirma con el primer código y guarda el secreto cifrado', async () => {
    const sup = await crearUsuario('ADMIN', true);
    expect((await get(sup, '/auth/totp')).json()).toEqual({ esSupervisor: true, inscrito: false });

    const mala = await post(sup, '/auth/totp/inscripcion', { clave: 'otra' });
    expect(mala.statusCode).toBe(401);

    const ini = await post(sup, '/auth/totp/inscripcion', { clave: CLAVE });
    expect(ini.headers['cache-control']).toBe('no-store');
    const p = ini.json() as { secreto: string; uri: string; qr: string };
    expect(p.secreto).toMatch(/^([A-Z2-7]{4} ){7}[A-Z2-7]{4}$/);
    expect(p.uri).toContain(`otpauth://totp/NoheMI%3A${sup.username}?secret=${p.secreto.replace(/ /g, '')}`);
    expect(p.qr.startsWith('data:image/png;base64,')).toBe(true);

    const errado = await post(sup, '/auth/totp/confirmar', { codigo: codigoActual(p.secreto, 5) });
    expect(errado.statusCode).toBe(400);
    expect((await post(sup, '/auth/totp/confirmar', { codigo: codigoActual(p.secreto) })).statusCode).toBe(204);
    expect((await get(sup, '/auth/totp')).json()).toEqual({ esSupervisor: true, inscrito: true });

    // El secreto no se guarda en claro
    const fila = await prisma.usuario.findUniqueOrThrow({ where: { id: sup.id }, select: { totp_secret_enc: true } });
    const guardado = Buffer.from(fila.totp_secret_enc as Uint8Array);
    expect(guardado.includes(base32Decodificar(p.secreto))).toBe(false);
    expect(guardado.length).toBe(1 + 12 + 16 + 20);

    // Sin inscripción pendiente ya no se puede confirmar
    expect((await post(sup, '/auth/totp/confirmar', { codigo: codigoActual(p.secreto) })).statusCode).toBe(400);
    const eventos = await prisma.eventoAuditoria.findMany({ where: { usuario_id: sup.id }, select: { accion: true } });
    expect(eventos.map((e) => e.accion)).toEqual(expect.arrayContaining(['TOTP_INSCRIPCION_FALLIDA', 'TOTP_INSCRITO']));
  });

  it('solo los supervisores pueden inscribirse', async () => {
    const cajero = await crearUsuario('CAJERO', false);
    expect((await get(cajero, '/auth/totp')).json()).toEqual({ esSupervisor: false, inscrito: false });
    const r = await post(cajero, '/auth/totp/inscripcion', { clave: CLAVE });
    expect(r.statusCode).toBe(403);
    expect(r.json().codigo).toBe('PROHIBIDO');
  });
});

describe('Autorización en caliente', () => {
  let admin: Usuario;
  let contador: Usuario;
  let cajero: Usuario;
  let secretoAdmin: string;

  beforeAll(async () => {
    admin = await crearUsuario('ADMIN', true);
    contador = await crearUsuario('CONTADOR', true);
    cajero = await crearUsuario('CAJERO', false);
    secretoAdmin = await inscribir(admin);
  });

  it('emite una aprobación de un solo uso con el PIN dinámico, sin tocar la sesión del cajero', async () => {
    // Otro paso de tiempo para no chocar con el código usado en la inscripción
    const r = await post(cajero, '/autorizaciones', solicitud(admin.username, codigoActual(secretoAdmin, 1)));
    expect(r.statusCode).toBe(201);
    const a = r.json() as { id: string; accion: string; aprobador: { id: string; nombre: string }; expiraEn: string };
    expect(a).toMatchObject({ accion: 'factura:anular', aprobador: { id: admin.id, nombre: 'Prueba ADMIN' } });
    const segundos = (new Date(a.expiraEn).getTime() - Date.now()) / 1000;
    expect(segundos).toBeGreaterThan(100);
    expect(segundos).toBeLessThanOrEqual(120);

    const fila = await prisma.aprobacionSupervisor.findUniqueOrThrow({ where: { id: a.id } });
    expect(fila).toMatchObject({
      solicitante_id: cajero.id,
      aprobador_id: admin.id,
      estado: 'EMITIDA',
      recurso_id: 'FE-1001',
      contexto_hash: hashContexto({ lineas: 3, total: 125000 }),
    });
    const evento = await prisma.eventoAuditoria.findFirstOrThrow({ where: { aprobacion_id: a.id } });
    expect(evento).toMatchObject({ accion: 'APROBACION_PIN', usuario_id: cajero.id });

    // El cajero sigue en su sesión
    expect((await get(cajero, '/auth/sesion')).json().usuario.username).toBe(cajero.username);

    // El mismo código no sirve dos veces
    const repetido = await post(cajero, '/autorizaciones', solicitud(admin.username, codigoActual(secretoAdmin, 1)));
    expect(repetido.statusCode).toBe(403);
    expect(repetido.json().mensaje).toContain('ya fue utilizado');
  });

  it('valida facultades, segregación de funciones y datos de la solicitud', async () => {
    const sinFacultad = await post(cajero, '/autorizaciones', solicitud(contador.username, CLAVE, { metodo: 'CLAVE' }));
    expect(sinFacultad.statusCode).toBe(403);
    expect(sinFacultad.json()).toMatchObject({ codigo: 'AUTORIZACION_RECHAZADA', mensaje: expect.stringContaining('Anular factura') });

    const cajon = await post(cajero, '/autorizaciones', solicitud(contador.username, CLAVE, { metodo: 'CLAVE', accion: 'caja:abrir_cajon' }));
    expect(cajon.statusCode).toBe(201);

    const propia = await post(admin, '/autorizaciones', solicitud(admin.username, CLAVE, { metodo: 'CLAVE' }));
    expect(propia.statusCode).toBe(403);
    expect(propia.json().codigo).toBe('SOD');

    const noSupervisor = await post(admin, '/autorizaciones', solicitud(cajero.username, CLAVE, { metodo: 'CLAVE', accion: 'caja:abrir_cajon' }));
    expect(noSupervisor.json().codigo).toBe('AUTORIZACION_RECHAZADA');

    const inexistente = await post(cajero, '/autorizaciones', solicitud('no.existe', '123456'));
    expect(inexistente.json()).toMatchObject({ codigo: 'AUTORIZACION_RECHAZADA', mensaje: 'Supervisor o código incorrectos' });

    const sinTotp = await post(cajero, '/autorizaciones', solicitud(contador.username, '123456', { accion: 'caja:abrir_cajon' }));
    expect(sinTotp.json().mensaje).toContain('no tiene PIN dinámico');

    const invalida = await post(cajero, '/autorizaciones', solicitud(admin.username, 'abc', { accion: 'otra:cosa', motivo: 'x' }));
    expect(invalida.statusCode).toBe(400);
    expect(invalida.json().campos.map((c: { ruta: string }) => c.ruta)).toEqual(expect.arrayContaining(['accion', 'motivo']));
  });

  it('bloquea al supervisor tras 5 intentos fallidos, incluso con el código correcto', async () => {
    const sup = await crearUsuario('ADMIN', true);
    const secreto = await inscribir(sup);
    const malo = codigoActual(secreto, 6);
    for (let i = 4; i >= 1; i--) {
      const r = await post(cajero, '/autorizaciones', solicitud(sup.username, malo));
      expect(r.json()).toMatchObject({ codigo: 'AUTORIZACION_RECHAZADA', detalle: { intentosRestantes: i } });
    }
    const quinto = await post(cajero, '/autorizaciones', solicitud(sup.username, malo));
    expect(quinto.statusCode).toBe(423);
    expect(quinto.json().codigo).toBe('PIN_BLOQUEADO');

    const correcto = await post(cajero, '/autorizaciones', solicitud(sup.username, codigoActual(secreto, 1)));
    expect(correcto.statusCode).toBe(423);
    expect(correcto.json().detalle.minutosRestantes).toBe(15);
    expect(await prisma.eventoAuditoria.count({ where: { accion: 'PIN_BLOQUEADO', entidad_id: sup.id } })).toBe(1);
  });

  it('el consumo es atómico, de un solo uso y atado a solicitante, acción, recurso y payload', async () => {
    const consumir = app.get(ConsumirAprobacion);
    const r = await post(cajero, '/autorizaciones', solicitud(admin.username, CLAVE, { metodo: 'CLAVE' }));
    const id = (r.json() as { id: string }).id;
    const base = { aprobacionId: id, solicitanteId: cajero.id, accion: 'factura:anular' as const, recursoId: 'FE-1001', contexto: { lineas: 3, total: 125000 } };

    for (const distinto of [
      { contexto: { lineas: 3, total: 1 } },
      { recursoId: 'FE-9999' },
      { solicitanteId: admin.id },
      { accion: 'venta:descuento_extra' as const },
    ]) {
      const fallo = await consumir.ejecutar({ ...base, ...distinto });
      expect(!fallo.ok && fallo.error.codigo).toBe('APROBACION_INVALIDA');
    }

    // Dos consumos simultáneos: exactamente uno gana
    const [a, b] = await Promise.all([consumir.ejecutar(base), consumir.ejecutar(base)]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    expect((a.ok ? a : b)).toEqual({ ok: true, value: { aprobadorId: admin.id } });
    const fila = await prisma.aprobacionSupervisor.findUniqueOrThrow({ where: { id } });
    expect(fila.estado).toBe('CONSUMIDA');
    expect(fila.consumida_en).not.toBeNull();
  });

  it('una aprobación vencida no se consume y el registro la muestra como VENCIDA', async () => {
    const hace = (min: number) => new Date(Date.now() - min * 60_000);
    const vencida = await prisma.aprobacionSupervisor.create({
      data: {
        codigo_accion: 'caja:abrir_cajon',
        contexto_hash: hashContexto({}),
        motivo: 'Prueba de vencimiento',
        solicitante_id: cajero.id,
        aprobador_id: admin.id,
        emitida_en: hace(5),
        expira_en: hace(3),
      },
    });
    const r = await app.get(ConsumirAprobacion).ejecutar({ aprobacionId: vencida.id, solicitanteId: cajero.id, accion: 'caja:abrir_cajon', contexto: {} });
    expect(r.ok).toBe(false);

    const lista = await get(admin, '/autorizaciones?limite=200');
    expect(lista.statusCode).toBe(200);
    const elementos = (lista.json() as { elementos: { id: string; estado: string; solicitante: string; aprobador: string }[] }).elementos;
    expect(elementos.find((e) => e.id === vencida.id)).toMatchObject({ estado: 'VENCIDA', solicitante: cajero.username, aprobador: admin.username });
    expect(elementos.some((e) => e.estado === 'CONSUMIDA')).toBe(true);

    expect((await get(cajero, '/autorizaciones')).statusCode).toBe(403);
    expect((await get(admin, '/autorizaciones?limite=0')).statusCode).toBe(400);
  });
});