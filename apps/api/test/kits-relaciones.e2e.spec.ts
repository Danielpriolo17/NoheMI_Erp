/**
 * E2E · RF-07 kits y RF-05 sustitutos/complementarios, sobre PostgreSQL y Redis reales.
 */
import { randomUUID } from 'node:crypto';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { crearPrismaClient, type PrismaClient } from '@nohemi/db';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/app.setup';
import { Argon2Hasher } from '../src/modulos/identidad/infraestructura/argon2.hasher';

const ORIGEN = { origin: 'http://localhost:3000' };
const CLAVE = 'ClaveDePrueba#2026';
const s = randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();

type Cookies = Record<string, string>;
let app: NestFastifyApplication;
let prisma: PrismaClient;
let admin: Cookies;
let bodeguero: Cookies;
let cajero: Cookies;
const unidades = new Map<string, string>();
let iva19: string;
let categoriaId: string;
let bodegaId: string;
const creados: string[] = [];
const ids: Record<string, string> = {};

async function sesion(rol: string): Promise<Cookies> {
  const username = `kit_${randomUUID().slice(0, 8)}`;
  const r = await prisma.rol.findUniqueOrThrow({ where: { codigo: rol } });
  await prisma.usuario.create({
    data: { username, nombre_completo: `Prueba ${rol}`, password_hash: await new Argon2Hasher().generar(CLAVE), debe_cambiar_clave: false, usuario_rol_usuario: { create: { rol_id: r.id } } },
  });
  const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', headers: ORIGEN, payload: { username, password: CLAVE } });
  return { nh_sesion: login.cookies.find((c) => c.name === 'nh_sesion')?.value ?? '' };
}

const llamar = (metodo: 'GET' | 'POST' | 'PUT' | 'DELETE', cookies: Cookies, url: string, payload?: object) =>
  app.inject({ method: metodo, url: `/api/v1${url}`, headers: ORIGEN, cookies, ...(payload ? { payload } : {}) });

const producto = (sku: string, unidad: string, extra: Record<string, unknown> = {}) => ({
  sku: `${sku}-${s}`,
  nombre: `${sku} prueba ${s}`,
  categoriaId,
  unidadBaseId: unidades.get(unidad),
  impuestoId: iva19,
  presentaciones: [{ unidadId: unidades.get(unidad), factor: '1', esCompra: true, esVenta: true, predeterminadaVenta: true, codigos: [] }],
  ...extra,
});

async function crear(clave: string, cuerpo: object): Promise<string> {
  const r = await llamar('POST', admin, '/catalogo/productos', cuerpo);
  expect(r.statusCode).toBe(201);
  ids[clave] = r.json().id;
  creados.push(r.json().id);
  return r.json().id;
}

const kitBase = (componentes: { productoId: string; cantidad: string }[], extra: Record<string, unknown> = {}) =>
  producto('KIT', 'UND', {
    esKit: true,
    componentes,
    presentaciones: [{ unidadId: unidades.get('UND'), factor: '1', esCompra: false, esVenta: true, predeterminadaVenta: true, codigos: [] }],
    ...extra,
  });

beforeAll(async () => {
  const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = modulo.createNestApplication<NestFastifyApplication>(new FastifyAdapter({ genReqId: () => randomUUID() }));
  await configurarApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  prisma = crearPrismaClient({ connectionString: process.env.DATABASE_URL as string });
  [admin, bodeguero, cajero] = [await sesion('ADMIN'), await sesion('BODEGUERO'), await sesion('CAJERO')];

  const maestros = (await llamar('GET', admin, '/catalogo/maestros')).json() as { unidades: { id: string; codigo: string }[]; impuestos: { id: string; codigo: string }[] };
  for (const u of maestros.unidades) unidades.set(u.codigo, u.id);
  iva19 = maestros.impuestos.find((i) => i.codigo === 'IVA19')?.id as string;
  categoriaId = (await llamar('POST', admin, '/catalogo/categorias', { codigo: `K${s}`, nombre: `Kits e2e ${s}` })).json().id;
  bodegaId = (await prisma.bodega.findFirstOrThrow({ where: { estado: 'ACTIVO', permite_facturacion: true, sucursal: { estado: 'ACTIVO' } }, orderBy: [{ sucursal: { nombre: 'asc' } }, { codigo: 'asc' }] })).id;

  await crear('taladro', producto('TAL', 'UND', { pesoKgBase: '1.8', volumenM3Base: '0.004' }));
  await crear('brocas', producto('BRO', 'JGO', { pesoKgBase: '0.25' }));
  await crear('cable', producto('CAB', 'M', { pesoKgBase: '0.21' }));
});

afterAll(async () => {
  // Nada se borra: saldos en cero y productos inactivos (primero los kits)
  await prisma.inventarioSaldo.updateMany({ where: { producto_id: { in: creados } }, data: { fisico: 0, disponible: 0, bloqueado_venta: false } });
  await prisma.producto.updateMany({ where: { id: { in: creados }, es_kit: true }, data: { estado: 'INACTIVO' } });
  await prisma.producto.updateMany({ where: { id: { in: creados } }, data: { estado: 'INACTIVO' } });
  await prisma.categoria.update({ where: { id: categoriaId }, data: { estado: 'INACTIVO' } });
  await app.close();
  await prisma.$disconnect();
});

describe('Kits (RF-07)', () => {
  it('crea el kit, calcula peso y volumen y rechaza composiciones inválidas', async () => {
    const componentes = [
      { productoId: ids.taladro as string, cantidad: '1' },
      { productoId: ids.brocas as string, cantidad: '2' },
      { productoId: ids.cable as string, cantidad: '2.5' },
    ];
    const kit = await crear('kit', kitBase(componentes, { pesoKgBase: '99' }));
    const ficha = (await llamar('GET', admin, `/catalogo/productos/${kit}`)).json();
    expect(ficha).toMatchObject({ esKit: true, pesoKgBase: '2.825', volumenM3Base: '0.004' });
    expect(ficha.componentes.map((c: { producto: { sku: string }; cantidad: string }) => `${c.producto.sku}:${Number(c.cantidad)}`).sort()).toEqual(
      [`BRO-${s}:2`, `CAB-${s}:2.5`, `TAL-${s}:1`].sort(),
    );
    const taladro = (await llamar('GET', admin, `/catalogo/productos/${ids.taladro}`)).json();
    expect(taladro.usadoEnKits.map((k: { sku: string }) => k.sku)).toEqual([`KIT-${s}`]);

    const error = async (cuerpo: object) => (await llamar('POST', admin, '/catalogo/productos', cuerpo)).json();
    expect((await error(kitBase([componentes[0] as never], { sku: `K1-${s}` }))).campos[0]).toMatchObject({ ruta: 'componentes' });
    expect((await error(kitBase([...componentes, { productoId: kit, cantidad: '1' }], { sku: `K2-${s}` }))).mensaje).toContain('no se anidan');
    expect((await error(kitBase([{ productoId: ids.taladro as string, cantidad: '1.5' }, componentes[1] as never], { sku: `K3-${s}` }))).mensaje).toContain('solo enteros');
    expect((await error(kitBase(componentes, { sku: `K4-${s}`, unidadBaseId: unidades.get('M'), presentaciones: [{ unidadId: unidades.get('M'), factor: '1', esCompra: false, esVenta: true, predeterminadaVenta: true }] }))).mensaje).toContain('no admite decimales');
    const comprable = kitBase(componentes, { sku: `K5-${s}` }) as { presentaciones: { esCompra: boolean }[] };
    (comprable.presentaciones[0] as { esCompra: boolean }).esCompra = true;
    expect((await error(comprable)).campos[0].mensaje).toContain('no se compra');
    expect((await error(producto('NOKIT', 'UND', { componentes }))).campos[0].mensaje).toContain('Solo un kit');
  });

  it('calcula los kits vendibles con el componente más escaso, por bodega', async () => {
    const saldo = (producto: string, disponible: number, bloqueado = false) =>
      prisma.inventarioSaldo.upsert({
        where: { producto_id_bodega_id: { producto_id: producto, bodega_id: bodegaId } },
        create: { producto_id: producto, bodega_id: bodegaId, fisico: disponible, disponible, bloqueado_venta: bloqueado },
        update: { fisico: disponible, disponible, bloqueado_venta: bloqueado },
      });
    await saldo(ids.taladro as string, 5);
    await saldo(ids.brocas as string, 7);
    await saldo(ids.cable as string, 100);
    const ver = async () => ((await llamar('GET', cajero, `/catalogo/productos/${ids.kit}/disponibilidad-kit`)).json().bodegas as { bodega: { id: string }; disponible: string; limitante: { sku: string; bloqueado: boolean } }[]).find((b) => b.bodega.id === bodegaId);
    expect(await ver()).toMatchObject({ disponible: '3', limitante: { sku: `BRO-${s}`, bloqueado: false } });
    await saldo(ids.taladro as string, 5, true);
    expect(await ver()).toMatchObject({ disponible: '0', limitante: { sku: `TAL-${s}`, bloqueado: true } });
    expect((await llamar('GET', cajero, `/catalogo/productos/${ids.taladro}/disponibilidad-kit`)).json().codigo).toBe('VALIDACION');
  });

  it('edita la composición con bloqueo optimista y protege los componentes de kits vigentes', async () => {
    const ficha = (await llamar('GET', admin, `/catalogo/productos/${ids.kit}`)).json();
    const edicion = {
      nombre: ficha.nombre,
      categoriaId,
      impuestoId: iva19,
      version: ficha.version,
      estado: 'ACTIVO',
      presentaciones: ficha.presentaciones.map((p: { id: string; unidad: { id: string }; factor: string }) => ({ id: p.id, unidadId: p.unidad.id, factor: p.factor, esCompra: false, esVenta: true, predeterminadaVenta: true, codigos: [] })),
      componentes: [
        { productoId: ids.taladro, cantidad: '1' },
        { productoId: ids.brocas, cantidad: '1' },
      ],
    };
    const bodega = await llamar('PUT', bodeguero, `/catalogo/productos/${ids.kit}`, edicion);
    expect(bodega.json()).toMatchObject({ codigo: 'PROHIBIDO', mensaje: expect.stringContaining('componentes del kit') });
    expect((await llamar('PUT', admin, `/catalogo/productos/${ids.kit}`, edicion)).statusCode).toBe(204);
    const editada = (await llamar('GET', admin, `/catalogo/productos/${ids.kit}`)).json();
    expect(editada).toMatchObject({ version: ficha.version + 1, pesoKgBase: '2.05' });
    expect(editada.componentes).toHaveLength(2);

    const taladro = (await llamar('GET', admin, `/catalogo/productos/${ids.taladro}`)).json();
    const inactivar = {
      nombre: taladro.nombre,
      categoriaId,
      impuestoId: iva19,
      version: taladro.version,
      estado: 'INACTIVO',
      pesoKgBase: taladro.pesoKgBase,
      volumenM3Base: taladro.volumenM3Base,
      presentaciones: taladro.presentaciones.map((p: { id: string; unidad: { id: string }; factor: string }) => ({ id: p.id, unidadId: p.unidad.id, factor: p.factor, esCompra: true, esVenta: true, predeterminadaVenta: true, codigos: [] })),
    };
    expect((await llamar('PUT', admin, `/catalogo/productos/${ids.taladro}`, inactivar)).json().mensaje).toContain(`KIT-${s}`);
    expect((await llamar('PUT', admin, `/catalogo/productos/${ids.taladro}`, { ...inactivar, estado: 'DESCONTINUADO' })).statusCode).toBe(204);
  });
});

describe('Sustitutos y complementarios (RF-05)', () => {
  const rel = (id: string) => llamar('GET', cajero, `/catalogo/productos/${id}/relaciones`).then((r) => r.json() as { sustitutos: { sku: string }[]; complementarios: { sku: string }[] });
  const skus = (xs: { sku: string }[]) => xs.map((x) => x.sku);

  beforeAll(async () => {
    await crear('soldadura', producto('SOL', 'UND'));
    await crear('limpiador', producto('LIM', 'UND'));
    await crear('cable2', producto('CAB2', 'M'));
  });

  it('los sustitutos son recíprocos y los complementarios van en un sentido', async () => {
    expect((await llamar('POST', admin, `/catalogo/productos/${ids.cable}/relaciones`, { relacionadoId: ids.cable2, tipo: 'SUSTITUTO' })).statusCode).toBe(204);
    expect((await llamar('POST', admin, `/catalogo/productos/${ids.cable}/relaciones`, { relacionadoId: ids.soldadura, tipo: 'COMPLEMENTARIO' })).statusCode).toBe(204);
    expect((await llamar('POST', admin, `/catalogo/productos/${ids.cable}/relaciones`, { relacionadoId: ids.limpiador, tipo: 'COMPLEMENTARIO' })).statusCode).toBe(204);

    expect(await rel(ids.cable as string)).toMatchObject({ sustitutos: [{ sku: `CAB2-${s}` }], complementarios: [{ sku: `SOL-${s}` }, { sku: `LIM-${s}` }] });
    expect(skus((await rel(ids.cable2 as string)).sustitutos)).toEqual([`CAB-${s}`]);
    expect((await rel(ids.soldadura as string)).complementarios).toEqual([]);
  });

  it('valida, ordena y desvincula', async () => {
    const vincular = (c: Cookies, relacionadoId: string, tipo: string) => llamar('POST', c, `/catalogo/productos/${ids.cable}/relaciones`, { relacionadoId, tipo });
    expect((await vincular(admin, ids.cable2 as string, 'SUSTITUTO')).json().codigo).toBe('DUPLICADO');
    expect((await vincular(admin, ids.soldadura as string, 'SUSTITUTO')).json().codigo).toBe('VALIDACION');
    expect((await vincular(admin, ids.cable as string, 'COMPLEMENTARIO')).json().codigo).toBe('VALIDACION');
    expect((await vincular(admin, randomUUID(), 'COMPLEMENTARIO')).json().codigo).toBe('NO_ENCONTRADO');
    expect((await vincular(bodeguero, ids.taladro as string, 'COMPLEMENTARIO')).json().codigo).toBe('PROHIBIDO');
    expect((await vincular(cajero, ids.taladro as string, 'COMPLEMENTARIO')).statusCode).toBe(403);

    const orden = (lista: (string | undefined)[]) => llamar('PUT', admin, `/catalogo/productos/${ids.cable}/relaciones/COMPLEMENTARIO/orden`, { ids: lista });
    expect((await orden([ids.limpiador, ids.soldadura])).statusCode).toBe(204);
    expect(skus((await rel(ids.cable as string)).complementarios)).toEqual([`LIM-${s}`, `SOL-${s}`]);
    expect((await orden([ids.limpiador])).json().codigo).toBe('VALIDACION');
    expect((await llamar('PUT', admin, `/catalogo/productos/${ids.cable}/relaciones/OTRO/orden`, { ids: [] })).statusCode).toBe(400);

    expect((await llamar('DELETE', admin, `/catalogo/productos/${ids.cable2}/relaciones/SUSTITUTO/${ids.cable}`)).statusCode).toBe(204);
    expect((await rel(ids.cable as string)).sustitutos).toEqual([]);
    expect((await llamar('DELETE', admin, `/catalogo/productos/${ids.cable2}/relaciones/SUSTITUTO/${ids.cable}`)).json().codigo).toBe('NO_ENCONTRADO');

    const auditados = await prisma.eventoAuditoria.count({ where: { modulo: 'CATALOGO', entidad_id: { in: [ids.cable as string, ids.cable2 as string] }, accion: { in: ['VINCULAR', 'DESVINCULAR', 'ORDENAR_VINCULOS'] } } });
    expect(auditados).toBe(5);
  });
});