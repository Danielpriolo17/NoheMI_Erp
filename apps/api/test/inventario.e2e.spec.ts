/**
 * E2E · RF-06 / RF-09 / RF-11 · Kardex valorizado, existencias y ajustes con aprobación,
 * sobre PostgreSQL y Redis reales.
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
let bodeguero2: Cookies;
let contador: Cookies;
let cajero: Cookies;
let bodegaId: string;
const ids: Record<string, string> = {};
const presentaciones: Record<string, string> = {};

async function sesion(rol: string): Promise<Cookies> {
  const username = `inv_${randomUUID().slice(0, 8)}`;
  const r = await prisma.rol.findUniqueOrThrow({ where: { codigo: rol } });
  await prisma.usuario.create({
    data: { username, nombre_completo: `Prueba ${rol}`, password_hash: await new Argon2Hasher().generar(CLAVE), debe_cambiar_clave: false, usuario_rol_usuario: { create: { rol_id: r.id } } },
  });
  const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', headers: ORIGEN, payload: { username, password: CLAVE } });
  return { nh_sesion: login.cookies.find((c) => c.name === 'nh_sesion')?.value ?? '' };
}

const llamar = (metodo: 'GET' | 'POST', cookies: Cookies, url: string, payload?: object) =>
  app.inject({ method: metodo, url: `/api/v1${url}`, headers: ORIGEN, cookies, ...(payload ? { payload } : {}) });

const proponer = async (c: Cookies, motivo: string, lineas: object[], justificacion = 'Ajuste de prueba automatizada') =>
  llamar('POST', c, '/inventario/ajustes', { bodegaId, motivo, justificacion, lineas });
const aprobar = (id: string, costos: object[] = []) => llamar('POST', admin, `/inventario/ajustes/${id}/aprobar`, { costos });
const existencia = async (c: Cookies, clave: string) =>
  ((await llamar('GET', c, `/inventario/existencias?q=${encodeURIComponent(`${clave}-${s}`)}&bodegaId=${bodegaId}`)).json().elementos as Record<string, unknown>[])[0];

beforeAll(async () => {
  const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = modulo.createNestApplication<NestFastifyApplication>(new FastifyAdapter({ genReqId: () => randomUUID() }));
  await configurarApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  prisma = crearPrismaClient({ connectionString: process.env.DATABASE_URL as string });
  [admin, bodeguero, bodeguero2, contador, cajero] = [await sesion('ADMIN'), await sesion('BODEGUERO'), await sesion('BODEGUERO'), await sesion('CONTADOR'), await sesion('CAJERO')];

  const m = (await llamar('GET', admin, '/catalogo/maestros')).json() as { unidades: { id: string; codigo: string }[]; impuestos: { id: string; codigo: string }[] };
  const U = Object.fromEntries(m.unidades.map((u) => [u.codigo, u.id])) as Record<string, string>;
  const iva = m.impuestos.find((i) => i.codigo === 'IVA19')?.id;
  const categoriaId = (await llamar('POST', admin, '/catalogo/categorias', { codigo: `I${s}`, nombre: `Inventario e2e ${s}` })).json().id;
  const crear = async (clave: string, unidad: string, extra: object = {}, otras: { unidad: string; factor: string }[] = []) => {
    const r = await llamar('POST', admin, '/catalogo/productos', {
      sku: `${clave}-${s}`,
      nombre: `${clave} inventario ${s}`,
      categoriaId,
      unidadBaseId: U[unidad],
      impuestoId: iva,
      presentaciones: [
        { unidadId: U[unidad], factor: '1', esCompra: true, esVenta: true, predeterminadaVenta: true, codigos: [] },
        ...otras.map((o) => ({ unidadId: U[o.unidad], factor: o.factor, esCompra: true, esVenta: true, predeterminadaVenta: false, codigos: [] })),
      ],
      ...extra,
    });
    expect(r.statusCode).toBe(201);
    ids[clave] = r.json().id;
    const ficha = (await llamar('GET', admin, `/catalogo/productos/${r.json().id}`)).json();
    for (const p of ficha.presentaciones) presentaciones[`${clave}:${p.unidad.codigo}`] = p.id;
  };
  await crear('CAB', 'M', {}, [{ unidad: 'ROLLO', factor: '100' }]);
  await crear('TAL', 'UND', { controlaSerie: true, garantiaDias: 365 });
  await crear('GUA', 'PAR');
  bodegaId = (await llamar('GET', admin, '/inventario/bodegas')).json().find((b: { esVirtual: boolean; permiteFacturacion: boolean }) => !b.esVirtual && b.permiteFacturacion).id;
});

afterAll(async () => {
  // El Kardex no se borra: se anulan las propuestas pendientes, se retira lo que quedó en
  // existencia con un ajuste aprobado y los productos de prueba quedan inactivos
  await prisma.ajusteInventario.updateMany({ where: { estado: 'PENDIENTE', ajuste_lineas: { some: { producto_id: { in: Object.values(ids) } } } }, data: { estado: 'ANULADO' } });
  const saldos = await prisma.inventarioSaldo.findMany({ where: { producto_id: { in: Object.values(ids) }, disponible: { gt: 0 } } });
  for (const saldo of saldos) {
    const series = await prisma.serie.findMany({ where: { producto_id: saldo.producto_id, bodega_id: saldo.bodega_id, estado: 'EN_STOCK' }, select: { numero: true } });
    const r = await llamar('POST', bodeguero, '/inventario/ajustes', {
      bodegaId: saldo.bodega_id,
      motivo: 'ERROR_DIGITACION',
      justificacion: 'Limpieza de las pruebas automatizadas',
      lineas: [{ productoId: saldo.producto_id, sentido: 'SALIDA', cantidad: saldo.disponible.toString(), series: series.map((x) => x.numero) }],
    });
    await aprobar(r.json().id);
  }
  await prisma.producto.updateMany({ where: { id: { in: Object.values(ids) } }, data: { estado: 'INACTIVO' } });
  await app.close();
  await prisma.$disconnect();
});

describe('Inventario inicial y Kardex (RF-09, RF-11)', () => {
  let inicial: string;

  it('el bodeguero propone sin costos y nada entra al Kardex hasta aprobar', async () => {
    const r = await proponer(bodeguero, 'INVENTARIO_INICIAL', [
      { productoId: ids.CAB, presentacionId: presentaciones['CAB:ROLLO'], sentido: 'ENTRADA', cantidad: '10' },
      { productoId: ids.TAL, sentido: 'ENTRADA', cantidad: '2', series: ['dwd-001', 'DWD-002'] },
      { productoId: ids.GUA, sentido: 'ENTRADA', cantidad: '30' },
    ], 'Conteo físico de arranque del sistema');
    expect(r.statusCode).toBe(201);
    expect(r.json().numero).toMatch(/^AJ-\d{6}$/);
    inicial = r.json().id;

    expect((await proponer(bodeguero, 'INVENTARIO_INICIAL', [{ productoId: ids.CAB, sentido: 'ENTRADA', cantidad: '1', costoUnitario: '10' }])).json().codigo).toBe('PROHIBIDO');
    expect((await proponer(bodeguero, 'INVENTARIO_INICIAL', [{ productoId: ids.TAL, sentido: 'ENTRADA', cantidad: '2', series: ['X1'] }])).json().mensaje).toContain('un número por unidad');
    expect((await proponer(bodeguero, 'ROBO', [{ productoId: ids.CAB, sentido: 'ENTRADA', cantidad: '1' }])).json().mensaje).toContain('solo admite salidas');
    expect((await proponer(admin, 'MERMA', [{ productoId: ids.CAB, sentido: 'SALIDA', cantidad: '1' }])).statusCode).toBe(403);

    expect(await existencia(admin, 'CAB')).toBeUndefined();
    const detalle = (await llamar('GET', bodeguero, `/inventario/ajustes/${inicial}`)).json();
    expect(detalle).toMatchObject({ estado: 'PENDIENTE', motivo: 'INVENTARIO_INICIAL', lineas: 3 });
    expect(detalle.lineasDetalle.find((l: { producto: { id: string } }) => l.producto.id === ids.CAB)).toMatchObject({ cantidadBase: '1000' });
    expect(detalle.lineasDetalle.find((l: { producto: { id: string } }) => l.producto.id === ids.TAL).series).toEqual(['DWD-001', 'DWD-002']);
    expect(detalle.lineasDetalle[0]).not.toHaveProperty('costoUnitario');
  });

  it('gerencia valoriza y aprueba: entran saldos, CPP, Kardex y series', async () => {
    expect((await llamar('POST', bodeguero, `/inventario/ajustes/${inicial}/aprobar`, { costos: [] })).statusCode).toBe(403);
    expect((await aprobar(inicial)).json()).toMatchObject({ codigo: 'VALIDACION', mensaje: expect.stringContaining('Asigne el costo') });
    const version = (await llamar('GET', admin, `/catalogo/productos/${ids.CAB}`)).json().version;
    expect(
      (await aprobar(inicial, [
        { productoId: ids.CAB, costoUnitario: '2500' },
        { productoId: ids.TAL, costoUnitario: '350000' },
        { productoId: ids.GUA, costoUnitario: '4200' },
      ])).statusCode,
    ).toBe(204);
    expect((await aprobar(inicial)).json().codigo).toBe('TRANSICION_INVALIDA');

    expect(await existencia(contador, 'CAB')).toMatchObject({ fisico: '1000', disponible: '1000', equivalencia: '10 ROLLO', cpp: '2500', valor: '2500000' });
    const paraBodega = await existencia(bodeguero, 'CAB');
    expect(paraBodega).toMatchObject({ fisico: '1000', equivalencia: '10 ROLLO' });
    expect(paraBodega).not.toHaveProperty('cpp');
    expect(paraBodega).not.toHaveProperty('valor');

    const kardex = (await llamar('GET', contador, `/inventario/kardex?productoId=${ids.CAB}`)).json();
    expect(kardex.elementos[0]).toMatchObject({ tipo: 'ENTRADA_AJUSTE', cantidad: '1000', saldoAnterior: '0', saldoNuevo: '1000', costoUnitario: '2500', costoTotal: '2500000', cppNuevo: '2500' });
    // Mover costos no invalida la ficha que alguien esté editando (bloqueo optimista)
    expect((await llamar('GET', admin, `/catalogo/productos/${ids.CAB}`)).json()).toMatchObject({ version, cpp: '2500' });

    const series = await prisma.serie.findMany({ where: { producto_id: ids.TAL }, include: { movimientos: true }, orderBy: { numero: 'asc' } });
    expect(series.map((x) => [x.numero, x.estado, x.bodega_id, x.movimientos.length])).toEqual([
      ['DWD-001', 'EN_STOCK', bodegaId, 1],
      ['DWD-002', 'EN_STOCK', bodegaId, 1],
    ]);
    expect((await proponer(bodeguero, 'INVENTARIO_INICIAL', [{ productoId: ids.CAB, sentido: 'ENTRADA', cantidad: '1' }])).json().mensaje).toContain('ya tiene movimientos');
  });

  it('pondera el CPP, valora salidas al CPP y registra averías y robos con su serie', async () => {
    const sobrante = (await proponer(bodeguero, 'ERROR_DIGITACION', [{ productoId: ids.CAB, sentido: 'ENTRADA', cantidad: '500' }])).json().id;
    expect((await aprobar(sobrante, [{ productoId: ids.CAB, costoUnitario: '2800' }])).statusCode).toBe(204);
    // (1.000 × 2.500 + 500 × 2.800) ÷ 1.500 = 2.600
    expect(await existencia(contador, 'CAB')).toMatchObject({ fisico: '1500', equivalencia: '15 ROLLO', cpp: '2600' });

    const rotura = (await proponer(bodeguero, 'ROTURA', [{ productoId: ids.CAB, sentido: 'SALIDA', cantidad: '15.5' }])).json().id;
    const robo = (await proponer(bodeguero, 'ROBO', [{ productoId: ids.TAL, sentido: 'SALIDA', cantidad: '1', series: ['DWD-002'] }])).json().id;
    expect((await proponer(bodeguero, 'ROBO', [{ productoId: ids.TAL, sentido: 'SALIDA', cantidad: '1', series: ['NO-EXISTE'] }])).json().mensaje).toContain('no está en el inventario');
    expect((await aprobar(rotura)).statusCode).toBe(204);
    expect((await aprobar(robo)).statusCode).toBe(204);

    expect(await existencia(contador, 'CAB')).toMatchObject({ fisico: '1484.5', equivalencia: '14 ROLLO + 84,5 M', cpp: '2600' });
    const [averia] = (await llamar('GET', contador, `/inventario/kardex?productoId=${ids.CAB}&limite=1`)).json().elementos;
    expect(averia).toMatchObject({ tipo: 'SALIDA_AVERIA', naturaleza: 'SALIDA', cantidad: '15.5', saldoAnterior: '1500', saldoNuevo: '1484.5', costoUnitario: '2600', costoTotal: '40300', cppNuevo: '2600' });
    const detalle = (await llamar('GET', contador, `/inventario/ajustes/${rotura}`)).json();
    expect(detalle).toMatchObject({ estado: 'APROBADO', valorTotal: '-40300' });
    expect(detalle.lineasDetalle[0]).toMatchObject({ costoUnitario: '2600', costoTotal: '40300' });
    expect((await prisma.serie.findFirstOrThrow({ where: { producto_id: ids.TAL, numero: 'DWD-002' } })).estado).toBe('DADA_DE_BAJA');
  });

  it('sin existencias suficientes la aprobación no aplica nada; luego se rechaza con motivo', async () => {
    const excesivo = (await proponer(bodeguero, 'ROBO', [
      { productoId: ids.GUA, sentido: 'SALIDA', cantidad: '5' },
      { productoId: ids.CAB, sentido: 'SALIDA', cantidad: '5000' },
    ])).json().id;
    expect((await aprobar(excesivo)).json()).toMatchObject({ codigo: 'STOCK_INSUFICIENTE', mensaje: expect.stringContaining(`CAB-${s}`) });
    // Todo o nada: los guantes tampoco salieron
    expect(await existencia(admin, 'GUA')).toMatchObject({ fisico: '30' });
    expect((await llamar('GET', admin, `/inventario/ajustes/${excesivo}`)).json().estado).toBe('PENDIENTE');

    expect((await llamar('POST', admin, `/inventario/ajustes/${excesivo}/rechazar`, { motivo: 'corto' })).statusCode).toBe(400);
    expect((await llamar('POST', admin, `/inventario/ajustes/${excesivo}/rechazar`, { motivo: 'La cantidad no corresponde al reporte de vigilancia' })).statusCode).toBe(204);
    expect((await llamar('POST', admin, `/inventario/ajustes/${excesivo}/rechazar`, { motivo: 'La cantidad no corresponde al reporte' })).json().codigo).toBe('TRANSICION_INVALIDA');
    expect((await llamar('GET', bodeguero, `/inventario/ajustes/${excesivo}`)).json()).toMatchObject({
      estado: 'RECHAZADO',
      motivoRechazo: 'La cantidad no corresponde al reporte de vigilancia',
      aprobadoPor: { nombre: 'Prueba ADMIN' },
    });
  });

  it('dos aprobaciones simultáneas por las últimas unidades: una pasa y la otra no (CB-04)', async () => {
    const a = (await proponer(bodeguero, 'MERMA', [{ productoId: ids.GUA, sentido: 'SALIDA', cantidad: '20' }])).json().id;
    const b = (await proponer(bodeguero2, 'MERMA', [{ productoId: ids.GUA, sentido: 'SALIDA', cantidad: '20' }])).json().id;
    const respuestas = await Promise.all([aprobar(a), aprobar(b)]);
    expect(respuestas.map((r) => r.statusCode).sort()).toEqual([204, 409]);
    expect(await existencia(admin, 'GUA')).toMatchObject({ fisico: '10', disponible: '10' });
    const kardex = (await llamar('GET', admin, `/inventario/kardex?productoId=${ids.GUA}`)).json().elementos;
    expect(kardex.map((k: { saldoNuevo: string }) => k.saldoNuevo)).toEqual(['10', '30']);
  });
});

describe('Visibilidad, anulación, paginación y exportación', () => {
  it('cada rol ve lo que le corresponde y quien propone puede anular su propuesta', async () => {
    const propio = (await proponer(bodeguero2, 'MERMA', [{ productoId: ids.GUA, sentido: 'SALIDA', cantidad: '1' }])).json().id;
    const delOtro = (await llamar('GET', bodeguero, `/inventario/ajustes?limite=100`)).json().elementos.map((x: { id: string }) => x.id);
    expect(delOtro).not.toContain(propio);
    expect((await llamar('GET', bodeguero, `/inventario/ajustes/${propio}`)).statusCode).toBe(404);
    expect((await llamar('GET', contador, `/inventario/ajustes?estado=PENDIENTE&limite=100`)).json().elementos.map((x: { id: string }) => x.id)).toContain(propio);
    expect((await llamar('GET', cajero, '/inventario/ajustes')).statusCode).toBe(403);
    expect((await llamar('POST', bodeguero, `/inventario/ajustes/${propio}/anular`)).statusCode).toBe(404);
    expect((await llamar('POST', bodeguero2, `/inventario/ajustes/${propio}/anular`)).statusCode).toBe(204);
    expect((await aprobar(propio)).json().codigo).toBe('TRANSICION_INVALIDA');
  });

  it('el Kardex pagina hacia atrás, oculta costos y se exporta a CSV para Excel', async () => {
    const p1 = (await llamar('GET', cajero, `/inventario/kardex?productoId=${ids.CAB}&limite=2`)).json();
    expect(p1.elementos).toHaveLength(2);
    expect(p1.elementos[0]).not.toHaveProperty('costoUnitario');
    expect(p1.producto).toMatchObject({ sku: `CAB-${s}`, unidadBase: 'M' });
    const p2 = (await llamar('GET', cajero, `/inventario/kardex?productoId=${ids.CAB}&limite=2&antesDe=${p1.siguiente}`)).json();
    expect(p2.elementos.map((k: { saldoNuevo: string }) => k.saldoNuevo)).toEqual(['1000']);
    expect(p2.siguiente).toBeNull();

    const csv = await llamar('GET', contador, `/inventario/kardex/exportar?productoId=${ids.CAB}`);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.headers['content-disposition']).toContain(`kardex-CAB-${s}`);
    const filas = csv.body.replace(/^﻿/, '').trim().split('\r\n');
    expect(filas[1]).toBe('Fecha;Fecha contable;Bodega;Movimiento;Documento;Entrada (M);Salida (M);Saldo;Costo unitario;Costo total;CPP;Usuario');
    expect(filas.at(-1)).toContain(';Avería;');
    expect(filas.at(-1)).toContain(';15,5;1484,5;2600;40300;2600;Prueba ADMIN');
    const sinCostos = (await llamar('GET', bodeguero, `/inventario/kardex/exportar?productoId=${ids.CAB}`)).body;
    expect(sinCostos).not.toContain('Costo unitario');

    const ficha = (await llamar('GET', cajero, `/inventario/existencias/producto/${ids.CAB}`)).json();
    expect(ficha).toMatchObject({ total: { fisico: '1484.5', equivalencia: '14 ROLLO + 84,5 M' } });
    expect(ficha).not.toHaveProperty('cpp');
  });
});