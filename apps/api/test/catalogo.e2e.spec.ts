/**
 * E2E · RF-05 Catálogo y RF-06 presentaciones, sobre PostgreSQL y Redis reales.
 */
import { randomUUID } from 'node:crypto';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { digitoControlGtin } from '@nohemi/contracts';
import { crearPrismaClient, type PrismaClient } from '@nohemi/db';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/app.setup';
import { Argon2Hasher } from '../src/modulos/identidad/infraestructura/argon2.hasher';

const ORIGEN = { origin: 'http://localhost:3000' };
const CLAVE = 'ClaveDePrueba#2026';
const sufijo = () => randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();
/** EAN-13 válido y único para cada corrida. */
const ean = () => {
  const base = `77${String(Date.now()).slice(-6)}${String(Math.floor(Math.random() * 10_000)).padStart(4, '0')}`;
  return `${base}${digitoControlGtin(base)}`;
};

type Cookies = Record<string, string>;
let app: NestFastifyApplication;
let prisma: PrismaClient;
let admin: Cookies;
let bodeguero: Cookies;
let cajero: Cookies;
let contador: Cookies;
const unidades = new Map<string, string>();
let iva19: string;
const creados = { productos: [] as string[], categorias: [] as string[], marcas: [] as string[] };

async function sesion(rol: string): Promise<Cookies> {
  const username = `cat_${randomUUID().slice(0, 8)}`;
  const r = await prisma.rol.findUniqueOrThrow({ where: { codigo: rol } });
  await prisma.usuario.create({
    data: { username, nombre_completo: `Prueba ${rol}`, password_hash: await new Argon2Hasher().generar(CLAVE), debe_cambiar_clave: false, usuario_rol_usuario: { create: { rol_id: r.id } } },
  });
  const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', headers: ORIGEN, payload: { username, password: CLAVE } });
  return { nh_sesion: login.cookies.find((c) => c.name === 'nh_sesion')?.value ?? '' };
}

const llamar = (metodo: 'GET' | 'POST' | 'PUT', cookies: Cookies, url: string, payload?: object) =>
  app.inject({ method: metodo, url: `/api/v1${url}`, headers: ORIGEN, cookies, ...(payload ? { payload } : {}) });

const presentacion = (unidad: string, factor: string, extra: Record<string, unknown> = {}) => ({
  unidadId: unidades.get(unidad),
  factor,
  esCompra: false,
  esVenta: true,
  predeterminadaVenta: false,
  codigos: [],
  ...extra,
});

beforeAll(async () => {
  const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = modulo.createNestApplication<NestFastifyApplication>(new FastifyAdapter({ genReqId: () => randomUUID() }));
  await configurarApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  prisma = crearPrismaClient({ connectionString: process.env.DATABASE_URL as string });
  [admin, bodeguero, cajero, contador] = [await sesion('ADMIN'), await sesion('BODEGUERO'), await sesion('CAJERO'), await sesion('CONTADOR')];

  const maestros = (await llamar('GET', admin, '/catalogo/maestros')).json() as { unidades: { id: string; codigo: string }[]; impuestos: { id: string; codigo: string }[] };
  for (const u of maestros.unidades) unidades.set(u.codigo, u.id);
  iva19 = maestros.impuestos.find((i) => i.codigo === 'IVA19')?.id as string;
});

afterAll(async () => {
  // Nada del catálogo se borra: lo creado por la prueba queda inactivo
  await prisma.producto.updateMany({ where: { id: { in: creados.productos } }, data: { estado: 'INACTIVO' } });
  await prisma.categoria.updateMany({ where: { id: { in: creados.categorias } }, data: { estado: 'INACTIVO' } });
  await prisma.marca.updateMany({ where: { id: { in: creados.marcas } }, data: { estado: 'INACTIVO' } });
  await app.close();
  await prisma.$disconnect();
});

describe('Maestros del catálogo', () => {
  it('trae unidades e IVA de la semilla y administra marcas y el árbol de categorías', async () => {
    expect(unidades.has('M') && unidades.has('ROLLO') && unidades.has('CAJA')).toBe(true);
    expect(iva19).toBeDefined();

    const nombre = `Marca Prueba ${sufijo()}`;
    const marca = await llamar('POST', admin, '/catalogo/marcas', { nombre });
    expect(marca.statusCode).toBe(201);
    creados.marcas.push(marca.json().id);
    expect((await llamar('POST', admin, '/catalogo/marcas', { nombre: nombre.toUpperCase() })).json().codigo).toBe('DUPLICADO');
    expect((await llamar('POST', cajero, '/catalogo/marcas', { nombre: 'Otra' })).statusCode).toBe(403);
    // El bodeguero edita productos con alcance PROPIO: no toca los maestros
    expect((await llamar('PUT', bodeguero, `/catalogo/marcas/${marca.json().id}`, { nombre: `${nombre} B`, estado: 'ACTIVO' })).json().codigo).toBe('PROHIBIDO');

    const s = sufijo();
    const raiz = await llamar('POST', admin, '/catalogo/categorias', { codigo: `E${s}`, nombre: 'Eléctricos prueba', margenMinimoPct: '25' });
    const sub = await llamar('POST', admin, '/catalogo/categorias', { codigo: `C${s}`, nombre: 'Cables prueba', padreId: raiz.json().id, topeMermaPct: '2.5' });
    const linea = await llamar('POST', admin, '/catalogo/categorias', { codigo: `L${s}`, nombre: 'Encauchetados prueba', padreId: sub.json().id });
    creados.categorias.push(raiz.json().id, sub.json().id, linea.json().id);
    expect([raiz.statusCode, sub.statusCode, linea.statusCode]).toEqual([201, 201, 201]);
    expect((await llamar('POST', admin, '/catalogo/categorias', { codigo: `X${s}`, nombre: 'Cuarto nivel', padreId: linea.json().id })).json().mensaje).toContain('3 niveles');

    const lista = (await llamar('GET', bodeguero, '/catalogo/maestros')).json().categorias as { id: string; ruta: string; nivel: number; topeMermaPct: string }[];
    expect(lista.find((c) => c.id === linea.json().id)).toMatchObject({ ruta: 'Eléctricos prueba › Cables prueba › Encauchetados prueba', nivel: 3 });
    expect(lista.find((c) => c.id === sub.json().id)?.topeMermaPct).toBe('2.5');
    expect((await llamar('PUT', bodeguero, `/catalogo/categorias/${sub.json().id}`, { nombre: 'Cables bodega', padreId: raiz.json().id, estado: 'ACTIVO' })).statusCode).toBe(403);

    const unidad = await llamar('POST', admin, '/catalogo/unidades', { codigo: `U${s.slice(0, 5)}`, nombre: 'Unidad de prueba', decimales: 1 });
    expect(unidad.statusCode).toBe(201);
    expect((await llamar('POST', admin, '/catalogo/unidades', { codigo: 'M', nombre: 'Metro', decimales: 2 })).json().codigo).toBe('DUPLICADO');
  });
});

describe('Productos (RF-05 / RF-06)', () => {
  const s = sufijo();
  const sku = `CAB-${s}`;
  const codigoRollo = ean();
  let categoriaRaiz: string;
  let categoriaLinea: string;
  let marcaId: string;
  let productoId: string;

  beforeAll(async () => {
    const raiz = await llamar('POST', admin, '/catalogo/categorias', { codigo: `PE${s}`, nombre: 'Eléctricos e2e' });
    const linea = await llamar('POST', admin, '/catalogo/categorias', { codigo: `PL${s}`, nombre: 'Encauchetados e2e', padreId: raiz.json().id });
    const marca = await llamar('POST', admin, '/catalogo/marcas', { nombre: `Procables ${s}` });
    [categoriaRaiz, categoriaLinea, marcaId] = [raiz.json().id, linea.json().id, marca.json().id];
    creados.categorias.push(categoriaRaiz, categoriaLinea);
    creados.marcas.push(marcaId);
  });

  const nuevo = () => ({
    sku: sku.toLowerCase(),
    nombre: 'Cable encauchetado 3x12',
    referenciaFabricante: 'CE-312',
    marcaId,
    categoriaId: categoriaLinea,
    unidadBaseId: unidades.get('M'),
    impuestoId: iva19,
    atributos: { Calibre: '12 AWG', Conductores: '3' },
    pesoKgBase: '0.21',
    presentaciones: [
      presentacion('M', '1', { esCompra: false, predeterminadaVenta: true, codigos: [`I${s}`] }),
      presentacion('ROLLO', '100', { esCompra: true, codigos: [codigoRollo] }),
    ],
  });

  it('crea la ficha con presentaciones y códigos, validando cada regla', async () => {
    const r = await llamar('POST', admin, '/catalogo/productos', nuevo());
    expect(r.statusCode).toBe(201);
    productoId = r.json().id;
    creados.productos.push(productoId);

    expect((await llamar('POST', admin, '/catalogo/productos', nuevo())).json().codigo).toBe('DUPLICADO');

    const otro = { ...nuevo(), sku: `OTRO-${s}` };
    const codigoAjeno = await llamar('POST', admin, '/catalogo/productos', otro);
    expect(codigoAjeno.json()).toMatchObject({ codigo: 'DUPLICADO', mensaje: expect.stringContaining(sku) });

    const malEan = { ...otro, presentaciones: [presentacion('M', '1', { predeterminadaVenta: true, codigos: ['7702004000013'] })] };
    expect((await llamar('POST', admin, '/catalogo/productos', malEan)).json().campos[0]).toMatchObject({ ruta: 'presentaciones.0.codigos.0', mensaje: expect.stringContaining('verificación') });

    const sinBase = { ...otro, presentaciones: [presentacion('ROLLO', '100', { predeterminadaVenta: true })] };
    expect((await llamar('POST', admin, '/catalogo/productos', sinBase)).json().campos.map((c: { mensaje: string }) => c.mensaje)).toContain('Debe incluir la presentación de la unidad base');

    const dosPredeterminadas = { ...otro, presentaciones: [presentacion('M', '1', { predeterminadaVenta: true }), presentacion('ROLLO', '100', { predeterminadaVenta: true })] };
    expect((await llamar('POST', admin, '/catalogo/productos', dosPredeterminadas)).statusCode).toBe(400);
    expect((await llamar('POST', bodeguero, '/catalogo/productos', otro)).statusCode).toBe(403);
  });

  it('busca por texto, atributos y código exacto, y oculta costos a quien no los puede ver', async () => {
    const buscar = (c: Cookies, q: string, extra = '') => llamar('GET', c, `/catalogo/productos?q=${encodeURIComponent(q)}${extra}`);
    const ids = async (c: Cookies, q: string, extra = '') => ((await buscar(c, q, extra)).json().elementos as { id: string }[]).map((e) => e.id);

    expect(await ids(admin, `12 awg ${s}`)).toContain(productoId);
    expect(await ids(admin, `encauchetado procables ${s}`)).toContain(productoId);
    expect(await ids(admin, `ELÉCTRICOS E2E ${s}`)).toContain(productoId); // categoría padre
    expect((await ids(admin, codigoRollo))[0]).toBe(productoId);
    expect(await ids(admin, '', `&categoriaId=${categoriaRaiz}`)).toContain(productoId);
    expect(await ids(admin, `100%_ ${s}`)).toEqual([]);

    const paraCajero = (await buscar(cajero, sku)).json().elementos[0];
    expect(paraCajero).toMatchObject({ sku, categoria: { ruta: 'Eléctricos e2e › Encauchetados e2e' }, codigoPrincipal: `I${s}`, impuesto: { codigo: 'IVA19', tarifaPct: '19' } });
    expect(paraCajero).not.toHaveProperty('cpp');
    expect((await buscar(contador, sku)).json().elementos[0]).toHaveProperty('cpp', '0');

    const lectura = (await llamar('GET', cajero, `/catalogo/codigo/${codigoRollo}`)).json();
    expect(lectura).toMatchObject({ producto: { id: productoId }, presentacion: { unidad: 'ROLLO', factor: '100' } });
    expect((await llamar('GET', cajero, `/catalogo/codigo/${sku.toLowerCase()}`)).json().presentacion).toMatchObject({ unidad: 'M', factor: '1' });
    expect((await llamar('GET', cajero, '/catalogo/codigo/NO-EXISTE-999')).statusCode).toBe(404);
  });

  it('edita con bloqueo optimista, inactiva presentaciones y protege la base', async () => {
    const ficha = (await llamar('GET', admin, `/catalogo/productos/${productoId}`)).json();
    expect(ficha).toMatchObject({ version: 1, unidadBase: { codigo: 'M' }, atributos: { Calibre: '12 AWG' } });
    expect(ficha.presentaciones.find((p: { unidad: { codigo: string } }) => p.unidad.codigo === 'ROLLO').codigos[0]).toEqual({ codigo: codigoRollo, tipo: 'EAN13' });

    const presentaciones = ficha.presentaciones.map((p: { id: string; unidad: { id: string }; factor: string; esCompra: boolean; esVenta: boolean; predeterminadaVenta: boolean; codigos: { codigo: string }[] }) => ({
      id: p.id,
      unidadId: p.unidad.id,
      factor: p.factor,
      esCompra: p.esCompra,
      esVenta: p.esVenta,
      predeterminadaVenta: p.predeterminadaVenta,
      codigos: p.codigos.map((c) => c.codigo),
    }));
    const edicion = { ...nuevo(), version: 1, estado: 'ACTIVO', presentaciones };
    delete (edicion as Record<string, unknown>).sku;
    delete (edicion as Record<string, unknown>).unidadBaseId;

    const base = presentaciones.find((p: { factor: string }) => Number(p.factor) === 1);
    const sinRollo = { ...edicion, nombre: 'Cable encauchetado 3x12 AWG', presentaciones: [base, presentacion('CAJA', '250', { codigos: [`K${s}`] })] };
    expect((await llamar('PUT', admin, `/catalogo/productos/${productoId}`, sinRollo)).statusCode).toBe(204);
    expect((await llamar('PUT', admin, `/catalogo/productos/${productoId}`, sinRollo)).json().codigo).toBe('VERSION_DESACTUALIZADA');

    const editada = (await llamar('GET', admin, `/catalogo/productos/${productoId}`)).json();
    expect(editada.version).toBe(2);
    expect(editada.presentaciones.map((p: { unidad: { codigo: string }; estado: string }) => `${p.unidad.codigo}:${p.estado}`).sort()).toEqual(['CAJA:ACTIVO', 'M:ACTIVO', 'ROLLO:INACTIVO']);
    // El código del rollo se liberó al inactivarse la presentación: ya no resuelve y otro producto puede usarlo
    expect((await llamar('GET', cajero, `/catalogo/codigo/${codigoRollo}`)).statusCode).toBe(404);
    const reutiliza = await llamar('POST', admin, '/catalogo/productos', {
      ...nuevo(),
      sku: `REU-${s}`,
      presentaciones: [presentacion('M', '1', { predeterminadaVenta: true, codigos: [codigoRollo] })],
    });
    expect(reutiliza.statusCode).toBe(201);
    creados.productos.push(reutiliza.json().id);

    const sinBase = { ...sinRollo, version: 2, presentaciones: [presentacion('CAJA', '250', { predeterminadaVenta: true })] };
    expect((await llamar('PUT', admin, `/catalogo/productos/${productoId}`, sinBase)).statusCode).toBe(400);
  });

  it('el bodeguero solo cambia códigos, peso y volumen', async () => {
    const ficha = (await llamar('GET', bodeguero, `/catalogo/productos/${productoId}`)).json();
    expect(ficha).not.toHaveProperty('costoUltimo');
    const presentaciones = ficha.presentaciones.map((p: { id: string; unidad: { id: string; codigo: string }; factor: string; esCompra: boolean; esVenta: boolean; predeterminadaVenta: boolean; estado: string; codigos: { codigo: string }[] }) => ({
      id: p.id,
      unidadId: p.unidad.id,
      factor: p.factor,
      esCompra: p.esCompra,
      esVenta: p.esVenta,
      predeterminadaVenta: p.predeterminadaVenta,
      estado: p.estado,
      codigos: [...p.codigos.map((c) => c.codigo), ...(p.unidad.codigo === 'M' ? [`B${s}`] : [])],
    }));
    const edicion = {
      nombre: ficha.nombre,
      descripcion: ficha.descripcion,
      referenciaFabricante: ficha.referenciaFabricante,
      marcaId: ficha.marca.id,
      categoriaId: ficha.categoria.id,
      impuestoId: ficha.impuesto.id,
      atributos: ficha.atributos,
      controlaSerie: ficha.controlaSerie,
      garantiaDias: ficha.garantiaDias,
      pesoKgBase: '0.25',
      volumenM3Base: '0.0004',
      version: ficha.version,
      estado: ficha.estado,
      presentaciones,
    };
    expect((await llamar('PUT', bodeguero, `/catalogo/productos/${productoId}`, edicion)).statusCode).toBe(204);
    const comercial = await llamar('PUT', bodeguero, `/catalogo/productos/${productoId}`, { ...edicion, version: ficha.version + 1, nombre: 'Otro nombre' });
    expect(comercial.json()).toMatchObject({ codigo: 'PROHIBIDO', mensaje: expect.stringContaining('nombre') });

    const final = (await llamar('GET', admin, `/catalogo/productos/${productoId}`)).json();
    expect(final.pesoKgBase).toBe('0.25');
    expect(final.presentaciones.find((p: { esBase: boolean }) => p.esBase).codigos.map((c: { codigo: string }) => c.codigo)).toContain(`B${s}`);
  });

  it('renombrar la marca actualiza la búsqueda; una categoría con productos activos no se inactiva', async () => {
    expect((await llamar('PUT', admin, `/catalogo/marcas/${marcaId}`, { nombre: `Centelsa ${s}`, estado: 'ACTIVO' })).statusCode).toBe(204);
    const r = (await llamar('GET', admin, `/catalogo/productos?q=centelsa%20${s}`)).json().elementos as { id: string }[];
    expect(r.map((e) => e.id)).toContain(productoId);

    const inactivar = await llamar('PUT', admin, `/catalogo/categorias/${categoriaLinea}`, { nombre: 'Encauchetados e2e', padreId: categoriaRaiz, estado: 'INACTIVO' });
    expect(inactivar.json().mensaje).toContain('productos activos');
    expect((await llamar('PUT', admin, `/catalogo/categorias/${categoriaRaiz}`, { nombre: `Electricidad ${s}`, estado: 'ACTIVO' })).statusCode).toBe(204);
    expect(((await llamar('GET', admin, `/catalogo/productos?q=electricidad%20${s}`)).json().elementos as { id: string }[]).map((e) => e.id)).toContain(productoId);

    const ciclo = await llamar('PUT', admin, `/catalogo/categorias/${categoriaRaiz}`, { nombre: 'Eléctricos e2e', padreId: categoriaLinea, estado: 'ACTIVO' });
    expect(ciclo.json().codigo).toBe('VALIDACION');

    const eventos = await prisma.eventoAuditoria.count({ where: { modulo: 'CATALOGO', entidad_id: productoId } });
    expect(eventos).toBeGreaterThanOrEqual(3);
  });
});