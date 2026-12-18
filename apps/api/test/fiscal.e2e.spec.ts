/**
 * E2E · RF-03 Consecutivos fiscales y RF-04 Terminales, sobre PostgreSQL y Redis reales.
 */
import { randomInt, randomUUID } from 'node:crypto';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { crearPrismaClient, type PrismaClient } from '@nohemi/db';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/app.setup';
import { EmisorNumeracion } from '../src/modulos/fiscal/aplicacion/emisor-numeracion';
import { UNIDAD_TRABAJO_FISCAL, type UnidadTrabajoFiscal } from '../src/modulos/fiscal/aplicacion/puertos';
import { fechaLocal } from '../src/modulos/fiscal/dominio/numeracion';
import { Argon2Hasher } from '../src/modulos/identidad/infraestructura/argon2.hasher';

const ORIGEN = { origin: 'http://localhost:3000' };
const CLAVE = 'ClaveDePrueba#2026';
const sufijo = () => randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();
/**
 * Prefijo DIAN de prueba (máx. 4 caracteres) con 36⁴ ≈ 1,7 millones de combinaciones. Los números
 * de un prefijo nunca se reutilizan, ni inactivos: un prefijo corto repetido entre corridas choca.
 */
const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const prefijoAleatorio = () => Array.from({ length: 4 }, () => ALFABETO[randomInt(ALFABETO.length)]).join('');
const enDias = (n: number) => fechaLocal(new Date(Date.now() + n * 86_400_000), 'America/Bogota');

let app: NestFastifyApplication;
let prisma: PrismaClient;
let admin: Record<string, string>;
let contador: Record<string, string>;
let cajero: Record<string, string>;
let sucursalId: string;
let bodegaMostrador: string;
let bodegaAlmacen: string;
const creados = { consecutivos: [] as string[], resoluciones: [] as string[] };

async function sesion(rol: string, terminal?: string): Promise<Record<string, string>> {
  const username = `fis_${randomUUID().slice(0, 8)}`;
  const r = await prisma.rol.findUniqueOrThrow({ where: { codigo: rol } });
  await prisma.usuario.create({
    data: {
      username,
      nombre_completo: `Prueba ${rol}`,
      password_hash: await new Argon2Hasher().generar(CLAVE),
      debe_cambiar_clave: false,
      usuario_rol_usuario: { create: { rol_id: r.id } },
    },
  });
  const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', headers: ORIGEN, payload: { username, password: CLAVE, ...(terminal ? { terminal } : {}) } });
  return { nh_sesion: login.cookies.find((c) => c.name === 'nh_sesion')?.value ?? '' };
}

const llamar = (metodo: 'GET' | 'POST' | 'PUT' | 'PATCH', cookies: Record<string, string>, url: string, payload?: object) =>
  app.inject({ method: metodo, url: `/api/v1${url}`, headers: ORIGEN, cookies, ...(payload ? { payload } : {}) });

const terminalPos = (codigo: string, extra: Record<string, unknown> = {}) => ({
  codigo,
  nombre: 'Caja de prueba',
  tipo: 'POS',
  sucursalId,
  bodegaDescargaId: bodegaMostrador,
  topeEfectivo: '1500000',
  inactividadMinutos: 5,
  perifericos: { cajonMonedero: false, lectorCodigoBarras: true },
  ...extra,
});

async function crearConsecutivo(payload: Record<string, unknown>) {
  const r = await llamar('POST', admin, '/fiscal/consecutivos', payload);
  if (r.statusCode === 201) creados.consecutivos.push(r.json().id);
  return r;
}

beforeAll(async () => {
  const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = modulo.createNestApplication<NestFastifyApplication>(new FastifyAdapter({ genReqId: () => randomUUID() }));
  await configurarApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  prisma = crearPrismaClient({ connectionString: process.env.DATABASE_URL as string });

  const s = await prisma.sucursal.create({ data: { codigo: `S${sufijo()}`, nombre: 'Sucursal de prueba' } });
  sucursalId = s.id;
  bodegaMostrador = (await prisma.bodega.create({ data: { sucursal_id: s.id, codigo: `M${sufijo()}`, nombre: 'Mostrador', tipo: 'MOSTRADOR', permite_facturacion: true } })).id;
  bodegaAlmacen = (await prisma.bodega.create({ data: { sucursal_id: s.id, codigo: `A${sufijo()}`, nombre: 'Almacén', tipo: 'ALMACEN' } })).id;
  [admin, contador, cajero] = [await sesion('ADMIN'), await sesion('CONTADOR'), await sesion('CAJERO')];
});

afterAll(async () => {
  // La numeración no se borra (la protege la BD): todo lo creado se inactiva para no dejar
  // alertas ni terminales de prueba visibles en la base de desarrollo
  const inactivo = { estado: 'INACTIVO' as const };
  await prisma.consecutivo.updateMany({ where: { id: { in: creados.consecutivos } }, data: inactivo });
  await prisma.resolucionFiscal.updateMany({ where: { id: { in: creados.resoluciones } }, data: inactivo });
  await prisma.terminal.updateMany({ where: { sucursal: { nombre: { in: ['Sucursal de prueba', 'Otra'] } } }, data: inactivo });
  await prisma.sucursal.updateMany({ where: { nombre: { in: ['Sucursal de prueba', 'Otra'] } }, data: inactivo });
  await app.close();
  await prisma.$disconnect();
});

describe('Terminales (RF-04)', () => {
  it('registra cajas POS validando código, tope, bodega y permisos', async () => {
    const codigo = `CAJA-${sufijo()}`;
    const r = await llamar('POST', admin, '/terminales', terminalPos(codigo.toLowerCase()));
    expect(r.statusCode).toBe(201);

    expect((await llamar('POST', admin, '/terminales', terminalPos(codigo))).json().codigo).toBe('DUPLICADO');
    const sinTope = await llamar('POST', admin, '/terminales', terminalPos(`CAJA-${sufijo()}`, { topeEfectivo: null }));
    expect(sinTope.json().campos.map((c: { ruta: string }) => c.ruta)).toContain('topeEfectivo');
    const bodegaSinFacturar = await llamar('POST', admin, '/terminales', terminalPos(`CAJA-${sufijo()}`, { bodegaDescargaId: bodegaAlmacen }));
    expect(bodegaSinFacturar.json()).toMatchObject({ codigo: 'VALIDACION', mensaje: expect.stringContaining('permitir facturación') });
    const cajonSinImpresora = await llamar('POST', admin, '/terminales', terminalPos(`CAJA-${sufijo()}`, { perifericos: { cajonMonedero: true } }));
    expect(cajonSinImpresora.statusCode).toBe(400);

    expect((await llamar('POST', contador, '/terminales', terminalPos(`CAJA-${sufijo()}`))).statusCode).toBe(403);
    expect((await llamar('GET', cajero, '/terminales')).statusCode).toBe(403);

    const lista = (await llamar('GET', contador, '/terminales')).json().elementos as { codigo: string; advertencias: string[]; topeEfectivo: string }[];
    const creada = lista.find((t) => t.codigo === codigo);
    expect(creada?.topeEfectivo).toBe('1500000.00');
    expect(creada?.advertencias).toEqual(expect.arrayContaining([expect.stringContaining('Sin consecutivo de venta'), 'Sin impresora de tirillas']));

    const sucursales = (await llamar('GET', admin, '/sucursales')).json().elementos as { id: string; bodegas: unknown[] }[];
    expect(sucursales.find((s) => s.id === sucursalId)?.bodegas).toHaveLength(2);
  });

  it('edita periféricos, estado e inactividad (la sesión de la caja la usa al ingresar)', async () => {
    const codigo = `CAJA-${sufijo()}`;
    const { id } = (await llamar('POST', admin, '/terminales', terminalPos(codigo))).json();
    const edicion = {
      ...terminalPos(codigo),
      inactividadMinutos: 3,
      estado: 'ACTIVO',
      perifericos: { impresoraTirillas: 'EPSON TM-T20III', anchoTirillaMm: 80, cajonMonedero: true, lectorCodigoBarras: true, bascula: { puerto: 'COM3', baudios: 9600 } },
    };
    expect((await llamar('PUT', admin, `/terminales/${id}`, edicion)).statusCode).toBe(204);
    const t = (await llamar('GET', admin, '/terminales')).json().elementos.find((x: { id: string }) => x.id === id);
    expect(t).toMatchObject({ inactividadMinutos: 3, perifericos: { impresoraTirillas: 'EPSON TM-T20III', bascula: { puerto: 'COM3', baudios: 9600 } } });

    const enCaja = await sesion('CAJERO', codigo);
    expect((await llamar('GET', enCaja, '/auth/sesion')).json()).toMatchObject({ inactividadSegundos: 180, terminal: { codigo } });

    expect((await llamar('PUT', admin, `/terminales/${id}`, { ...edicion, estado: 'INACTIVO' })).statusCode).toBe(204);
    // Una terminal inactiva ya no admite inicios de sesión
    expect(await sesion('CAJERO', codigo)).toEqual({ nh_sesion: '' });
    expect((await llamar('PUT', admin, `/terminales/${randomUUID()}`, edicion)).json().codigo).toBe('NO_ENCONTRADO');
  });
});

describe('Resoluciones y consecutivos (RF-03)', () => {
  const prefijo = prefijoAleatorio();
  let resolucionId: string;
  let terminalId: string;
  let consecutivoCaja: string;

  beforeAll(async () => {
    terminalId = (await llamar('POST', admin, '/terminales', terminalPos(`CAJA-${sufijo()}`))).json().id;
  });

  it('registra resoluciones sin rangos solapados y solo para documentos DIAN', async () => {
    const base = { tipoDocumento: 'TIRILLA_POS', numeroResolucion: `1876${sufijo()}`, prefijo: prefijo.toLowerCase(), numeroDesde: 1, numeroHasta: 100, vigenteDesde: enDias(-30), vigenteHasta: enDias(10) };
    const r = await llamar('POST', admin, '/fiscal/resoluciones', base);
    expect(r.statusCode).toBe(201);
    resolucionId = r.json().id;
    creados.resoluciones.push(resolucionId);

    expect((await llamar('POST', admin, '/fiscal/resoluciones', { ...base, numeroDesde: 50, numeroHasta: 150 })).json().codigo).toBe('RANGO_SOLAPADO');
    expect((await llamar('POST', admin, '/fiscal/resoluciones', { ...base, tipoDocumento: 'REMISION' })).json().campos[0].ruta).toBe('tipoDocumento');
    expect((await llamar('POST', admin, '/fiscal/resoluciones', { ...base, numeroDesde: 500, numeroHasta: 600, vigenteHasta: enDias(-1) })).json().codigo).toBe('RESOLUCION_NO_VIGENTE');
    expect((await llamar('POST', contador, '/fiscal/resoluciones', { ...base, numeroDesde: 700, numeroHasta: 800 })).statusCode).toBe(403);

    const lista = (await llamar('GET', contador, '/fiscal/resoluciones')).json().elementos;
    expect(lista.find((x: { id: string }) => x.id === resolucionId)).toMatchObject({ prefijo, diasRestantes: 10, usados: 0, esContingencia: false });
  });

  it('asigna sub-rangos por terminal dentro de la resolución, sin solapes ni duplicados de alcance', async () => {
    const caja = { tipoDocumento: 'TIRILLA_POS', resolucionId, alcance: 'TERMINAL', terminalId, rangoDesde: 1, rangoHasta: 20, siguiente: 18 };
    const r = await crearConsecutivo(caja);
    expect(r.statusCode).toBe(201);
    consecutivoCaja = r.json().id;

    expect((await crearConsecutivo({ ...caja, rangoDesde: 21, rangoHasta: 40, siguiente: 21 })).json().codigo).toBe('DUPLICADO');
    expect((await crearConsecutivo({ ...caja, alcance: 'GLOBAL', rangoDesde: 15, rangoHasta: 30, siguiente: 15 })).json().codigo).toBe('RANGO_SOLAPADO');
    expect((await crearConsecutivo({ ...caja, alcance: 'GLOBAL', rangoDesde: 90, rangoHasta: 120, siguiente: 90 })).json().mensaje).toContain('dentro de la resolución');
    expect((await crearConsecutivo({ ...caja, resolucionId: undefined })).json().campos[0].ruta).toBe('resolucionId');
    expect((await crearConsecutivo({ ...caja, siguiente: 50 })).json().campos[0].ruta).toBe('siguiente');

    // Bloque de 1.000 números al azar: aun con el mismo prefijo, dos corridas casi nunca se cruzan
    const desde = 1 + randomInt(999) * 1000;
    const remision = await crearConsecutivo({ tipoDocumento: 'REMISION', prefijo: prefijoAleatorio(), alcance: 'SUCURSAL', sucursalId, rangoDesde: desde, rangoHasta: desde + 999 });
    expect(remision.statusCode).toBe(201);

    const consecutivos = (await llamar('GET', admin, '/fiscal/consecutivos')).json().elementos;
    expect(consecutivos.find((c: { id: string }) => c.id === consecutivoCaja)).toMatchObject({
      prefijo,
      alcance: 'TERMINAL',
      sucursal: { id: sucursalId },
      siguiente: 18,
      usados: 17,
      disponibles: 3,
      porcentajeUso: 85,
    });

    const terminal = (await llamar('GET', admin, '/terminales')).json().elementos.find((t: { id: string }) => t.id === terminalId);
    expect(terminal.consecutivos.map((c: { tipoDocumento: string }) => c.tipoDocumento)).toEqual(expect.arrayContaining(['TIRILLA_POS', 'REMISION']));
    expect(terminal.advertencias).not.toContainEqual(expect.stringContaining('Sin consecutivo de venta'));

    const cambioSucursal = await llamar('PUT', admin, `/terminales/${terminalId}`, { ...terminalPos('X'), sucursalId: (await prisma.sucursal.create({ data: { codigo: `S${sufijo()}`, nombre: 'Otra' } })).id, bodegaDescargaId: null, estado: 'ACTIVO' });
    expect(cambioSucursal.json().mensaje).toContain('consecutivos asignados');
  });

  it('alerta al 85 % del sub-rango y 15 días antes del vencimiento', async () => {
    const alertas = (await llamar('GET', contador, '/fiscal/alertas')).json().elementos as { tipo: string; titulo: string; referencia: { id: string } }[];
    expect(alertas.find((a) => a.referencia.id === resolucionId)).toMatchObject({ tipo: 'VENCE_PRONTO', titulo: expect.stringContaining('vence en 10 días') });
    expect(alertas.find((a) => a.referencia.id === consecutivoCaja)).toMatchObject({ tipo: 'USO_RANGO', titulo: expect.stringContaining('85 %') });
    expect((await llamar('GET', cajero, '/fiscal/alertas')).statusCode).toBe(403);
  });

  it('emite números concurrentes sin saltos ni repetidos, y un rollback no consume número', async () => {
    const emisor = app.get(EmisorNumeracion);
    const uow = app.get<UnidadTrabajoFiscal>(UNIDAD_TRABAJO_FISCAL);
    const criterio = { tipoDocumento: 'TIRILLA_POS' as const, terminalId, sucursalId };

    // Un documento que falla después de pedir número: la transacción se revierte
    await expect(
      uow.ejecutar(null, async (repo) => {
        const n = await emisor.siguiente(repo, criterio);
        expect(n.ok && n.value.numero).toBe(18);
        throw new Error('falla al guardar la factura');
      }),
    ).rejects.toThrow('falla al guardar');

    const resultados = await Promise.all(Array.from({ length: 5 }, () => uow.ejecutar(null, (repo) => emisor.siguiente(repo, criterio))));
    const numeros = resultados.flatMap((r) => (r.ok ? [r.value.numero] : [])).sort((a, b) => a - b);
    expect(numeros).toEqual([18, 19, 20]);
    expect(resultados.filter((r) => !r.ok).map((r) => !r.ok && r.error.codigo)).toEqual(['NUMERACION_AGOTADA', 'NUMERACION_AGOTADA']);
    const documento = resultados.find((r) => r.ok && r.value.numero === 18);
    expect(documento?.ok && documento.value.documento).toBe(`${prefijo}18`);

    const fila = await prisma.consecutivo.findUniqueOrThrow({ where: { id: consecutivoCaja } });
    expect(fila.siguiente).toBe(21n);
    expect(fila.alerta_85_emitida).toBe(true);

    const alertas = (await llamar('GET', admin, '/fiscal/alertas')).json().elementos as { tipo: string; severidad: string; referencia: { id: string } }[];
    expect(alertas.find((a) => a.referencia.id === consecutivoCaja)).toMatchObject({ tipo: 'RANGO_AGOTADO', severidad: 'CRITICA' });
    expect(alertas[0]?.severidad).toBe('CRITICA');

    // La BD impide saltos aunque alguien intente mover el consecutivo a mano (NH080)
    await expect(prisma.consecutivo.update({ where: { id: consecutivoCaja }, data: { siguiente: 30n } })).rejects.toThrow();
  });

  it('inactivar libera el alcance; una resolución inactiva bloquea la emisión', async () => {
    expect((await llamar('PATCH', admin, `/fiscal/consecutivos/${consecutivoCaja}/estado`, { estado: 'INACTIVO' })).statusCode).toBe(204);
    const nuevo = await crearConsecutivo({ tipoDocumento: 'TIRILLA_POS', resolucionId, alcance: 'TERMINAL', terminalId, rangoDesde: 21, rangoHasta: 60 });
    expect(nuevo.statusCode).toBe(201);
    expect((await llamar('PATCH', admin, `/fiscal/consecutivos/${consecutivoCaja}/estado`, { estado: 'ACTIVO' })).json().codigo).toBe('DUPLICADO');

    expect((await llamar('PATCH', contador, `/fiscal/resoluciones/${resolucionId}/estado`, { estado: 'INACTIVO' })).statusCode).toBe(204);
    const emisor = app.get(EmisorNumeracion);
    const r = await app.get<UnidadTrabajoFiscal>(UNIDAD_TRABAJO_FISCAL).ejecutar(null, (repo) => emisor.siguiente(repo, { tipoDocumento: 'TIRILLA_POS', terminalId, sucursalId }));
    expect(!r.ok && r.error.codigo).toBe('RESOLUCION_NO_VIGENTE');

    expect((await llamar('PATCH', admin, `/fiscal/resoluciones/${randomUUID()}/estado`, { estado: 'ACTIVO' })).json().codigo).toBe('NO_ENCONTRADO');
    const eventos = await prisma.eventoAuditoria.count({ where: { modulo: 'FISCAL', entidad_id: { in: [resolucionId, consecutivoCaja] } } });
    expect(eventos).toBeGreaterThanOrEqual(4);
  });
});