/**
 * E2E · RF-12 · Listas de precios y motor de liquidación sobre PostgreSQL y Redis reales:
 * permisos por rol, piso de margen mínimo, historial, ajustes masivos, descuentos por volumen
 * y liquidación con respaldo en la lista predeterminada.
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
let gerente: Cookies;
let contador: Cookies;
let vendedor: Cookies;
let cajero: Cookies;
let bodeguero: Cookies;
let sucursalId: string;
let bodegaId: string;
let categoriaId: string;
let mostrador: string;
let mayorista: string;
const pu: Record<string, string> = {};
const prod: Record<string, string> = {};

async function sesion(rol: string): Promise<Cookies> {
  const username = `lp_${randomUUID().slice(0, 8)}`;
  const r = await prisma.rol.findUniqueOrThrow({ where: { codigo: rol } });
  await prisma.usuario.create({
    data: { username, nombre_completo: `Prueba ${rol}`, password_hash: await new Argon2Hasher().generar(CLAVE), debe_cambiar_clave: false, usuario_rol_usuario: { create: { rol_id: r.id } } },
  });
  const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', headers: ORIGEN, payload: { username, password: CLAVE } });
  return { nh_sesion: login.cookies.find((c) => c.name === 'nh_sesion')?.value ?? '' };
}

const llamar = (metodo: 'GET' | 'POST' | 'PUT' | 'DELETE', cookies: Cookies, url: string, payload?: object) =>
  app.inject({ method: metodo, url: `/api/v1${url}`, headers: ORIGEN, cookies, ...(payload ? { payload } : {}) });

async function ajustar(motivo: string, lineas: object[], costos: object[] = []) {
  const r = await llamar('POST', bodeguero, '/inventario/ajustes', { bodegaId, motivo, justificacion: 'Preparación de la prueba de precios', lineas });
  expect(r.statusCode).toBe(201);
  expect((await llamar('POST', gerente, `/inventario/ajustes/${r.json().id}/aprobar`, { costos })).statusCode).toBe(204);
}
const liquidar = (quien: Cookies, listaPrecioId: string | null, lineas: object[]) => llamar('POST', quien, '/ventas/precios/liquidar', { listaPrecioId, lineas });

beforeAll(async () => {
  const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = modulo.createNestApplication<NestFastifyApplication>(new FastifyAdapter({ genReqId: () => randomUUID() }));
  await configurarApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  prisma = crearPrismaClient({ connectionString: process.env.DATABASE_URL as string });
  gerente = await sesion('ADMIN');
  contador = await sesion('CONTADOR');
  vendedor = await sesion('VENDEDOR');
  cajero = await sesion('CAJERO');
  bodeguero = await sesion('BODEGUERO');
  mostrador = (await prisma.listaPrecio.findFirstOrThrow({ where: { es_predeterminada: true } })).id;

  const suc = await prisma.sucursal.create({ data: { codigo: `P${s}`, nombre: `Sede precios ${s}` } });
  sucursalId = suc.id;
  bodegaId = (await prisma.bodega.create({ data: { sucursal_id: suc.id, codigo: `P${s}-ALM`, nombre: 'Almacén precios', tipo: 'ALMACEN' } })).id;

  const m = (await llamar('GET', gerente, '/catalogo/maestros')).json() as { unidades: { id: string; codigo: string }[]; impuestos: { id: string; codigo: string }[] };
  const U = Object.fromEntries(m.unidades.map((u) => [u.codigo, u.id])) as Record<string, string>;
  const iva = m.impuestos.find((i) => i.codigo === 'IVA19')?.id;
  categoriaId = (await llamar('POST', gerente, '/catalogo/categorias', { codigo: `V${s}`, nombre: `Cementos ${s}`, margenMinimoPct: '10' })).json().id;
  for (const [clave, presentaciones] of [
    ['CEM', [{ unidadId: U.UND, factor: '1', esCompra: true, esVenta: true, predeterminadaVenta: true, codigos: [] }, { unidadId: U.CAJA, factor: '10', esCompra: false, esVenta: true, predeterminadaVenta: false, codigos: [] }]],
    ['ARE', [{ unidadId: U.UND, factor: '1', esCompra: true, esVenta: true, predeterminadaVenta: true, codigos: [] }]],
    ['NUE', [{ unidadId: U.UND, factor: '1', esCompra: true, esVenta: true, predeterminadaVenta: true, codigos: [] }]],
  ] as const) {
    const r = await llamar('POST', gerente, '/catalogo/productos', {
      sku: `${clave}-${s}`,
      nombre: `${clave} precios ${s}`,
      categoriaId,
      unidadBaseId: U.UND,
      impuestoId: iva,
      presentaciones,
    });
    expect(r.statusCode).toBe(201);
    prod[clave] = r.json().id;
    const p = await prisma.productoUnidad.findMany({ where: { producto_id: prod[clave] }, include: { unidad: true } });
    for (const x of p) pu[`${clave}:${x.unidad.codigo}`] = x.id;
  }
  await ajustar(
    'INVENTARIO_INICIAL',
    [
      { productoId: prod.CEM, sentido: 'ENTRADA', cantidad: '100' },
      { productoId: prod.ARE, sentido: 'ENTRADA', cantidad: '50' },
    ],
    [
      { productoId: prod.CEM, costoUnitario: '25000' },
      { productoId: prod.ARE, costoUnitario: '8000' },
    ],
  );
});

afterAll(async () => {
  await prisma.listaPrecio.updateMany({ where: { es_predeterminada: true, id: { not: mostrador } }, data: { es_predeterminada: false } });
  await prisma.listaPrecio.update({ where: { id: mostrador }, data: { es_predeterminada: true } });
  await prisma.listaPrecio.updateMany({ where: { codigo: { startsWith: `T${s}` } }, data: { estado: 'INACTIVO' } });
  await ajustar('ERROR_DIGITACION', [
    { productoId: prod.CEM, sentido: 'SALIDA', cantidad: '100' },
    { productoId: prod.ARE, sentido: 'SALIDA', cantidad: '50' },
  ]);
  await prisma.producto.updateMany({ where: { id: { in: Object.values(prod) } }, data: { estado: 'INACTIVO' } });
  await prisma.categoria.update({ where: { id: categoriaId }, data: { estado: 'INACTIVO' } });
  await prisma.bodega.updateMany({ where: { sucursal_id: sucursalId }, data: { estado: 'INACTIVO' } });
  await prisma.sucursal.update({ where: { id: sucursalId }, data: { estado: 'INACTIVO' } });
  await app.close();
  await prisma.$disconnect();
});

describe('Listas de precios (RF-12)', () => {
  it('cada rol ve lo suyo: gerencia administra, el contador consulta y quien vende solo liquida', async () => {
    expect((await llamar('GET', vendedor, '/ventas/listas')).statusCode).toBe(403);
    expect((await llamar('GET', bodeguero, '/ventas/listas/opciones')).statusCode).toBe(403);
    const opciones = (await llamar('GET', vendedor, '/ventas/listas/opciones')).json() as { codigo: string; predeterminada: boolean }[];
    expect(opciones.find((o) => o.codigo === 'MOSTRADOR')?.predeterminada).toBe(true);
    expect((await llamar('GET', contador, '/ventas/listas')).statusCode).toBe(200);
    expect((await llamar('POST', contador, '/ventas/listas', { codigo: `T${s}X`, nombre: 'No permitida', segmento: 'MAYORISTA' })).statusCode).toBe(403);

    const r = await llamar('POST', gerente, '/ventas/listas', { codigo: `t${s}may`, nombre: 'Mayorista de prueba', segmento: 'MAYORISTA' });
    expect(r.statusCode).toBe(201);
    mayorista = r.json().id;
    expect((await llamar('POST', gerente, '/ventas/listas', { codigo: `T${s}MAY`, nombre: 'Repetida', segmento: 'MAYORISTA' })).statusCode).toBe(409);
    expect((await llamar('PUT', gerente, `/ventas/listas/${mostrador}`, { nombre: 'Mostrador', segmento: 'MOSTRADOR', descripcion: null, estado: 'INACTIVO' })).statusCode).toBe(400);
  });

  it('guarda precios con historial y rechaza los que quedan bajo el margen mínimo', async () => {
    const bajo = await llamar('PUT', gerente, `/ventas/listas/${mostrador}/precios`, { cambios: [{ productoUnidadId: pu['CEM:UND'], precio: '27000' }] });
    expect(bajo.json()).toMatchObject({ codigo: 'MARGEN_MINIMO' });
    expect(bajo.json().mensaje).toContain('27500.00');
    const ok = await llamar('PUT', gerente, `/ventas/listas/${mostrador}/precios`, {
      cambios: [
        { productoUnidadId: pu['CEM:UND'], precio: '30000' },
        { productoUnidadId: pu['CEM:CAJA'], precio: '290000' },
        { productoUnidadId: pu['ARE:UND'], precio: '10000' },
      ],
    });
    expect(ok.json()).toEqual({ actualizados: 3 });
    // Sin cambios reales no hay historial nuevo
    expect((await llamar('PUT', gerente, `/ventas/listas/${mostrador}/precios`, { cambios: [{ productoUnidadId: pu['CEM:UND'], precio: '30000' }] })).json()).toEqual({ actualizados: 0 });
    expect((await llamar('PUT', contador, `/ventas/listas/${mostrador}/precios`, { cambios: [{ productoUnidadId: pu['CEM:UND'], precio: '31000' }] })).statusCode).toBe(403);

    const p = (await llamar('GET', gerente, `/ventas/listas/${mostrador}/precios?q=CEM-${s}`)).json();
    expect(p.total).toBe(1);
    const und = p.elementos[0].presentaciones.find((x: { unidad: string }) => x.unidad === 'UND');
    expect(und).toMatchObject({ precio: '30000', precioConIva: '35700.00', costo: '25000', precioMinimo: '27500', margenPct: '20.00', bajoMargen: false });
    expect((await llamar('GET', gerente, `/ventas/listas/${mostrador}/precios?vista=SIN_PRECIO&q=${s}`)).json().total).toBe(1);

    const h = (await llamar('GET', gerente, `/ventas/listas/${mostrador}/historial/${pu['CEM:UND']}`)).json();
    expect(h).toHaveLength(1);
    expect(h[0]).toMatchObject({ precioAnterior: null, precioNuevo: '30000', origen: 'MANUAL' });
    await expect(prisma.precioHistorial.updateMany({ where: { producto_unidad_id: pu['CEM:UND'] }, data: { origen: 'MANUAL' } })).rejects.toThrow();
  });

  it('ajusta masivamente con vista previa, redondeo y sin romper el margen', async () => {
    const vista = (await llamar('POST', gerente, `/ventas/listas/${mayorista}/ajuste-masivo/vista-previa`, { modo: 'COPIA_LISTA', origenId: mostrador, porcentaje: '-5', categoriaId, redondeo: '100' })).json();
    expect(vista).toMatchObject({ afectados: 3, bajoMargen: 0 });
    expect(vista.ejemplos.find((e: { sku: string; unidad: string }) => e.sku === `CEM-${s}` && e.unidad === 'UND').despuesConIva).toBe('33900.00');
    expect((await llamar('POST', gerente, `/ventas/listas/${mayorista}/ajuste-masivo`, { modo: 'COPIA_LISTA', origenId: mostrador, porcentaje: '-5', categoriaId, redondeo: '100' })).json()).toEqual({ actualizados: 3 });

    // −15 % deja los tres precios bajo su piso (cemento 27.500, arena 8.800): no se aplican
    const fuerte = (await llamar('POST', gerente, `/ventas/listas/${mayorista}/ajuste-masivo/vista-previa`, { modo: 'PORCENTAJE', porcentaje: '-15', categoriaId, redondeo: '0' })).json();
    expect(fuerte).toMatchObject({ afectados: 0, bajoMargen: 3 });
    // Por margen solo llena lo que no tiene precio
    const nue = (await llamar('POST', gerente, `/ventas/listas/${mayorista}/ajuste-masivo/vista-previa`, { modo: 'POR_MARGEN', margenPct: '30', categoriaId, redondeo: '50' })).json();
    expect(nue).toMatchObject({ afectados: 0 });
    expect((await llamar('POST', gerente, `/ventas/listas/${mayorista}/ajuste-masivo`, { modo: 'POR_MARGEN', margenPct: '30', categoriaId, redondeo: '50' })).statusCode).toBe(400);
    const h = await prisma.precioHistorial.findFirstOrThrow({ where: { lista_precio_id: mayorista, producto_unidad_id: pu['CEM:UND'] } });
    expect(h.origen).toBe('COPIA_LISTA');
  });

  it('liquida con descuento por volumen, respaldo en mostrador y piso de margen', async () => {
    expect((await llamar('POST', gerente, `/ventas/listas/${mayorista}/escalas`, { alcance: 'CATEGORIA', categoriaId, cantidadMinimaBase: '20', descuentoPct: '3' })).statusCode).toBe(201);
    expect((await llamar('POST', gerente, `/ventas/listas/${mayorista}/escalas`, { alcance: 'CATEGORIA', categoriaId, cantidadMinimaBase: '20', descuentoPct: '4' })).statusCode).toBe(409);
    const escala = await llamar('POST', gerente, `/ventas/listas/${mayorista}/escalas`, { alcance: 'PRODUCTO', productoId: prod.ARE, cantidadMinimaBase: '40', descuentoPct: '12' });
    expect(escala.statusCode).toBe(201);
    expect((await llamar('GET', contador, `/ventas/listas/${mayorista}/escalas`)).json()).toHaveLength(2);

    const r = await liquidar(vendedor, mayorista, [
      { productoUnidadId: pu['CEM:CAJA'], cantidad: '3' },
      { productoUnidadId: pu['ARE:UND'], cantidad: '45' },
      { productoUnidadId: pu['NUE:UND'], cantidad: '1' },
    ]);
    expect(r.statusCode).toBe(200);
    const l = r.json();
    expect(l.lista.codigo).toBe(`T${s}MAY`);
    expect(l.bloqueada).toBe(true);
    const [caja, arena, nueva] = l.lineas;
    // La caja quedó a 0,16 % de su piso (275.000): el 3 % de la categoría se recorta
    expect(caja).toMatchObject({ cantidadBase: '30', descuentoVolumenPct: '0.16', estadoMargen: 'LIMITADO', precioUnitario: '275021.445378', error: null });
    expect(caja.precioMinimo).toBeUndefined();
    // Arena: su escala propia (12 %) reemplaza a la de la categoría y se recorta al piso de 8.800
    expect(arena).toMatchObject({ descuentoVolumenPct: '7.32', estadoMargen: 'LIMITADO', precioUnitario: '8800.705882', descuentoMaximoPct: '0.00' });
    // Con gerencia sí viaja el precio mínimo
    expect((await liquidar(gerente, mayorista, [{ productoUnidadId: pu['ARE:UND'], cantidad: '1' }])).json().lineas[0].precioMinimo).toBe('8800');
    expect(nueva.error.codigo).toBe('SIN_PRECIO');

    // Sin precio en la lista del cliente se usa el de mostrador
    await llamar('PUT', gerente, `/ventas/listas/${mayorista}/precios`, { cambios: [{ productoUnidadId: pu['CEM:UND'], precio: null }] });
    const respaldo = (await liquidar(cajero, mayorista, [{ productoUnidadId: pu['CEM:UND'], cantidad: '1', descuentoManualPct: '6' }])).json();
    expect(respaldo.lineas[0]).toMatchObject({ listaAplicada: { id: mostrador }, precioLista: '30000', requiereAutorizacion: true, total: '33558.00' });
    expect(respaldo.requiereAutorizacion).toBe(true);
    const tope = (await liquidar(gerente, null, [{ productoUnidadId: pu['CEM:UND'], cantidad: '1', descuentoManualPct: '9' }])).json();
    expect(tope.lineas[0].error).toMatchObject({ codigo: 'MARGEN_MINIMO' });
    expect(tope.lineas[0].descuentoMaximoPct).toBe('8.33');
    expect((await liquidar(bodeguero, null, [{ productoUnidadId: pu['CEM:UND'], cantidad: '1' }])).statusCode).toBe(403);

    expect((await llamar('DELETE', gerente, `/ventas/listas/${mayorista}/escalas/${escala.json().id}`)).statusCode).toBe(204);
    expect((await llamar('DELETE', gerente, `/ventas/listas/${mayorista}/escalas/${escala.json().id}`)).statusCode).toBe(404);
  });

  it('cambia la lista predeterminada sin dejar dos ni una inactiva', async () => {
    expect((await llamar('POST', gerente, `/ventas/listas/${mayorista}/predeterminada`)).statusCode).toBe(204);
    expect((await prisma.listaPrecio.count({ where: { es_predeterminada: true } }))).toBe(1);
    expect((await llamar('POST', gerente, `/ventas/listas/${mostrador}/predeterminada`)).statusCode).toBe(204);
    expect((await llamar('PUT', gerente, `/ventas/listas/${mayorista}`, { nombre: 'Mayorista de prueba', segmento: 'MAYORISTA', descripcion: 'Inactiva', estado: 'INACTIVO' })).statusCode).toBe(204);
    expect((await llamar('POST', gerente, `/ventas/listas/${mayorista}/predeterminada`)).statusCode).toBe(400);
    expect((await liquidar(vendedor, mayorista, [{ productoUnidadId: pu['CEM:UND'], cantidad: '1' }])).statusCode).toBe(400);
  });
});