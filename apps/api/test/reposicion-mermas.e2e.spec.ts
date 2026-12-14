/**
 * E2E · RF-08 / RF-09 / CB-05 · Parámetros de stock, alertas, sugerencias de compra,
 * merma de corte con tope y trazabilidad por serie, sobre PostgreSQL y Redis reales.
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
let contador: Cookies;
let cajero: Cookies;
let bodegaId: string;
const ids: Record<string, string> = {};
const presentaciones: Record<string, string> = {};

async function sesion(rol: string): Promise<Cookies> {
  const username = `rep_${randomUUID().slice(0, 8)}`;
  const r = await prisma.rol.findUniqueOrThrow({ where: { codigo: rol } });
  await prisma.usuario.create({
    data: { username, nombre_completo: `Prueba ${rol}`, password_hash: await new Argon2Hasher().generar(CLAVE), debe_cambiar_clave: false, usuario_rol_usuario: { create: { rol_id: r.id } } },
  });
  const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', headers: ORIGEN, payload: { username, password: CLAVE } });
  return { nh_sesion: login.cookies.find((c) => c.name === 'nh_sesion')?.value ?? '' };
}

const llamar = (metodo: 'GET' | 'POST' | 'PUT', cookies: Cookies, url: string, payload?: object) =>
  app.inject({ method: metodo, url: `/api/v1${url}`, headers: ORIGEN, cookies, ...(payload ? { payload } : {}) });

/** Propuesta del bodeguero aprobada por gerencia. */
async function ajustar(motivo: string, lineas: object[], costos: object[] = []) {
  const r = await llamar('POST', bodeguero, '/inventario/ajustes', { bodegaId, motivo, justificacion: 'Preparación de la prueba automatizada', lineas });
  expect(r.statusCode).toBe(201);
  expect((await llamar('POST', admin, `/inventario/ajustes/${r.json().id}/aprobar`, { costos })).statusCode).toBe(204);
}
const merma = (c: Cookies, d: object) => llamar('POST', c, '/inventario/mermas', { bodegaId, ...d });
const sugerencias = async (c: Cookies, extra = '') =>
  (await llamar('GET', c, `/inventario/sugerencias-compra?q=${s}${extra}`)).json() as { elementos: Record<string, unknown>[]; totalEstimado?: string };

beforeAll(async () => {
  const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = modulo.createNestApplication<NestFastifyApplication>(new FastifyAdapter({ genReqId: () => randomUUID() }));
  await configurarApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  prisma = crearPrismaClient({ connectionString: process.env.DATABASE_URL as string });
  [admin, bodeguero, contador, cajero] = [await sesion('ADMIN'), await sesion('BODEGUERO'), await sesion('CONTADOR'), await sesion('CAJERO')];

  const m = (await llamar('GET', admin, '/catalogo/maestros')).json() as { unidades: { id: string; codigo: string }[]; impuestos: { id: string; codigo: string }[] };
  const U = Object.fromEntries(m.unidades.map((u) => [u.codigo, u.id])) as Record<string, string>;
  const iva = m.impuestos.find((i) => i.codigo === 'IVA19')?.id;
  const conTope = (await llamar('POST', admin, '/catalogo/categorias', { codigo: `R${s}`, nombre: `Cortables ${s}`, topeMermaPct: '2' })).json().id;
  const sinTope = (await llamar('POST', admin, '/catalogo/categorias', { codigo: `N${s}`, nombre: `Sin merma ${s}` })).json().id;
  const crear = async (clave: string, unidad: string, categoriaId: string, extra: object = {}, compra?: { unidad: string; factor: string }) => {
    const r = await llamar('POST', admin, '/catalogo/productos', {
      sku: `${clave}-${s}`,
      nombre: `${clave} reposicion ${s}`,
      categoriaId,
      unidadBaseId: U[unidad],
      impuestoId: iva,
      presentaciones: [
        { unidadId: U[unidad], factor: '1', esCompra: !compra, esVenta: true, predeterminadaVenta: true, codigos: [] },
        ...(compra ? [{ unidadId: U[compra.unidad], factor: compra.factor, esCompra: true, esVenta: true, predeterminadaVenta: false, codigos: [] }] : []),
      ],
      ...extra,
    });
    expect(r.statusCode).toBe(201);
    ids[clave] = r.json().id;
    const ficha = (await llamar('GET', admin, `/catalogo/productos/${r.json().id}`)).json();
    for (const p of ficha.presentaciones) presentaciones[`${clave}:${p.unidad.codigo}`] = p.id;
  };
  await crear('CAB', 'M', conTope, {}, { unidad: 'ROLLO', factor: '100' });
  await crear('TOR', 'UND', conTope, {}, { unidad: 'CAJA', factor: '500' });
  await crear('TAL', 'UND', conTope, { controlaSerie: true, garantiaDias: 365 });
  await crear('ARE', 'M3', sinTope);
  bodegaId = (await llamar('GET', admin, '/inventario/bodegas')).json().find((b: { esVirtual: boolean; permiteFacturacion: boolean }) => !b.esVirtual && b.permiteFacturacion).id;

  await ajustar(
    'INVENTARIO_INICIAL',
    [
      { productoId: ids.CAB, sentido: 'ENTRADA', cantidad: '1000' },
      { productoId: ids.TOR, sentido: 'ENTRADA', cantidad: '2000' },
      { productoId: ids.TAL, sentido: 'ENTRADA', cantidad: '2', series: [`S${s}-1`, `S${s}-2`] },
      { productoId: ids.ARE, sentido: 'ENTRADA', cantidad: '10' },
    ],
    [
      { productoId: ids.CAB, costoUnitario: '2500' },
      { productoId: ids.TOR, costoUnitario: '120' },
      { productoId: ids.TAL, costoUnitario: '350000' },
      { productoId: ids.ARE, costoUnitario: '90000' },
    ],
  );
});

afterAll(async () => {
  await prisma.ajusteInventario.updateMany({ where: { estado: 'PENDIENTE', ajuste_lineas: { some: { producto_id: { in: Object.values(ids) } } } }, data: { estado: 'ANULADO' } });
  const saldos = await prisma.inventarioSaldo.findMany({ where: { producto_id: { in: Object.values(ids) }, disponible: { gt: 0 } } });
  for (const saldo of saldos) {
    const series = await prisma.serie.findMany({ where: { producto_id: saldo.producto_id, bodega_id: saldo.bodega_id, estado: 'EN_STOCK' }, select: { numero: true } });
    await ajustar('ERROR_DIGITACION', [{ productoId: saldo.producto_id, sentido: 'SALIDA', cantidad: saldo.disponible.toString(), series: series.map((x) => x.numero) }]);
  }
  await prisma.inventarioSaldo.updateMany({ where: { producto_id: { in: Object.values(ids) } }, data: { stock_minimo: 0, stock_maximo: 0, dias_reposicion: 0 } });
  await prisma.producto.updateMany({ where: { id: { in: Object.values(ids) } }, data: { estado: 'INACTIVO' } });
  await app.close();
  await prisma.$disconnect();
});

describe('Parámetros de stock, alertas y sugerencias de compra (RF-08 / RF-09)', () => {
  it('gerencia fija mínimo, máximo y días de reposición por bodega', async () => {
    const url = `/inventario/parametros-stock/${ids.CAB}/${bodegaId}`;
    expect((await llamar('PUT', bodeguero, url, { stockMinimo: '300', stockMaximo: '1000', diasReposicion: 5 })).statusCode).toBe(403);
    expect((await llamar('PUT', admin, url, { stockMinimo: '300', stockMaximo: '200', diasReposicion: 5 })).json().campos[0].ruta).toBe('stockMaximo');
    expect((await llamar('PUT', admin, url, { stockMinimo: '300', stockMaximo: '1000', diasReposicion: 5 })).statusCode).toBe(204);
    expect((await llamar('PUT', admin, `/inventario/parametros-stock/${ids.TOR}/${bodegaId}`, { stockMinimo: '1.5', stockMaximo: '0', diasReposicion: 0 })).json().codigo).toBe('DECIMALES_NO_PERMITIDOS');
    expect((await llamar('PUT', admin, `/inventario/parametros-stock/${ids.TOR}/${bodegaId}`, { stockMinimo: '200', stockMaximo: '1000', diasReposicion: 3 })).statusCode).toBe(204);

    const p = (await llamar('GET', cajero, `/inventario/parametros-stock/producto/${ids.CAB}`)).json();
    expect(p.unidadBase).toEqual({ codigo: 'M', decimales: 2 });
    expect(p.bodegas.find((b: { bodega: { id: string } }) => b.bodega.id === bodegaId)).toMatchObject({ stockMinimo: '300', stockMaximo: '1000', diasReposicion: 5, disponible: '1000' });
    expect(await prisma.eventoAuditoria.count({ where: { accion: 'PARAMETROS_STOCK', entidad_id: ids.CAB } })).toBe(1);
  });

  it('alerta al cruzar el mínimo y sugiere volver al máximo en empaques de compra', async () => {
    expect((await sugerencias(admin)).elementos).toEqual([]);
    await ajustar('ROBO', [{ productoId: ids.CAB, sentido: 'SALIDA', cantidad: '760' }]);

    const alertas = (await llamar('GET', bodeguero, '/inventario/alertas-stock')).json();
    expect(alertas.bajoMinimo).toBeGreaterThanOrEqual(1);
    // La campana trae solo las 8 más urgentes: en una base con otros agotados puede no aparecer
    const enCampana = alertas.elementos.find((a: { producto: { id: string } }) => a.producto.id === ids.CAB);
    if (alertas.agotados + alertas.bajoMinimo <= 8) expect(enCampana).toMatchObject({ nivel: 'BAJO_MINIMO', disponible: '240', stockMinimo: '300' });
    expect((await llamar('GET', cajero, '/inventario/alertas-stock')).statusCode).toBe(403);

    const paraContador = await sugerencias(contador);
    expect(paraContador.elementos).toHaveLength(1);
    // Faltan 760 m para el máximo → 8 rollos de 100 (800 m) a $2.500
    expect(paraContador.elementos[0]).toMatchObject({
      nivel: 'BAJO_MINIMO',
      producto: { sku: `CAB-${s}`, categoria: `Cortables ${s}` },
      sugeridoBase: '800',
      sugeridoEmpaques: { cantidad: '8', codigo: 'ROLLO', factor: '100' },
      puntoReorden: '300',
      costoEstimado: '2000000',
    });
    expect(paraContador.totalEstimado).toBe('2000000');
    const paraBodega = await sugerencias(bodeguero);
    expect(paraBodega.elementos[0]).not.toHaveProperty('costoEstimado');
    expect(paraBodega).not.toHaveProperty('totalEstimado');

    // 2.000 tornillos con máximo de 1.000: exceso, solo si se pide
    const conExceso = await sugerencias(admin, '&conExceso=true');
    expect(conExceso.elementos.map((e) => [((e.producto as { sku: string }).sku), e.nivel, e.sugeridoBase])).toEqual([
      [`CAB-${s}`, 'BAJO_MINIMO', '800'],
      [`TOR-${s}`, 'SOBRE_MAXIMO', null],
    ]);

    const csv = await llamar('GET', contador, `/inventario/sugerencias-compra/exportar?q=${s}`);
    expect(csv.headers['content-type']).toContain('text/csv');
    const filas = csv.body.replace(/^﻿/, '').trim().split('\r\n');
    expect(filas[0]).toContain('Sugerido (empaques);Costo estimado');
    expect(filas[1]).toContain(';800;8 ROLLO;2000000');
  });
});

describe('Merma de corte y apertura de empaques (CB-05)', () => {
  it('registra la merma dentro del tope del mes directo en el Kardex', async () => {
    // Salidas del mes: 760 m (robo) → tope 2 % = 15,2 m
    const r = await merma(bodeguero, { productoId: ids.CAB, origen: 'CORTE', cantidad: '10', observacion: 'Retazo final del rollo' });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ ajuste: { numero: expect.stringMatching(/^AJ-/) }, porcentajeMes: '1.32', topePct: '2' });

    const ajuste = (await llamar('GET', contador, `/inventario/ajustes/${r.json().ajuste.id}`)).json();
    expect(ajuste).toMatchObject({ estado: 'APROBADO', motivo: 'MERMA_CORTE', justificacion: 'Merma técnica de corte: 10 M. Retazo final del rollo', aprobadoPor: null });
    expect(ajuste.lineasDetalle[0]).toMatchObject({ cantidadBase: '-10', costoUnitario: '2500', costoTotal: '25000' });
    const [ultimo] = (await llamar('GET', contador, `/inventario/kardex?productoId=${ids.CAB}&limite=1`)).json().elementos;
    expect(ultimo).toMatchObject({ tipo: 'SALIDA_MERMA_CORTE', cantidad: '10', saldoNuevo: '230' });
  });

  it('al superar el tope no registra, bloquea el SKU en el mes y alerta a auditoría', async () => {
    const antes = await prisma.alertaAntifraude.count({ where: { tipo: 'MERMA_EXCEDIDA' } });
    const r = await merma(bodeguero, { productoId: ids.CAB, origen: 'CORTE', cantidad: '6' });
    expect(r.statusCode).toBe(409);
    expect(r.json()).toMatchObject({ codigo: 'MERMA_EXCEDIDA', mensaje: expect.stringContaining('se notificó a auditoría') });
    expect((await llamar('GET', contador, `/inventario/kardex?productoId=${ids.CAB}&limite=1`)).json().elementos[0].saldoNuevo).toBe('230');
    expect(await prisma.alertaAntifraude.count({ where: { tipo: 'MERMA_EXCEDIDA' } })).toBe(antes + 1);
    const alerta = await prisma.alertaAntifraude.findFirstOrThrow({ where: { tipo: 'MERMA_EXCEDIDA' }, orderBy: { creado_en: 'desc' } });
    expect(alerta).toMatchObject({ severidad: 'ALTA', estado: 'ABIERTA', detalle: expect.objectContaining({ sku: `CAB-${s}`, cantidad: '6' }) });

    // Bloqueado el resto del mes, aun dentro del margen
    expect((await merma(bodeguero, { productoId: ids.CAB, origen: 'CORTE', cantidad: '0.5' })).json().codigo).toBe('MERMA_EXCEDIDA');
    const control = (await llamar('GET', contador, '/inventario/mermas?soloExcedidas=true')).json();
    expect(control.elementos.find((e: { producto: { id: string } }) => e.producto.id === ids.CAB)).toMatchObject({ salidas: '760', merma: '10', porcentaje: '1.32', umbralSuperado: true, categoria: { topeMermaPct: '2' } });
    expect((await llamar('GET', bodeguero, '/inventario/mermas')).statusCode).toBe(403);
  });

  it('deja constancia de la apertura de empaques, con o sin merma', async () => {
    const abrir = (cantidad: string, empaquesAbiertos = 1) =>
      merma(bodeguero, { productoId: ids.TOR, origen: 'APERTURA_EMPAQUE', presentacionAbiertaId: presentaciones[`TOR:CAJA`], empaquesAbiertos, cantidad });
    expect((await abrir('0', 2)).json()).toEqual({ ajuste: null, porcentajeMes: null, topePct: '2' });
    expect(await prisma.eventoAuditoria.count({ where: { accion: 'APERTURA_EMPAQUE', entidad_id: ids.TOR } })).toBe(1);

    await ajustar('ROBO', [{ productoId: ids.TOR, sentido: 'SALIDA', cantidad: '500' }]);
    const r = await abrir('5');
    expect(r.json()).toMatchObject({ porcentajeMes: '1', ajuste: { numero: expect.any(String) } });
    expect((await llamar('GET', contador, `/inventario/ajustes/${r.json().ajuste.id}`)).json().justificacion).toBe('Apertura de 1 CAJA × 500 UND: 5 UND de merma');
    expect((await abrir('501')).json().mensaje).toContain('supera el contenido');
  });

  it('rechaza lo que no admite merma automática', async () => {
    expect((await merma(bodeguero, { productoId: ids.TAL, origen: 'CORTE', cantidad: '1' })).json().mensaje).toContain('controla serie');
    const antes = await prisma.alertaAntifraude.count({ where: { tipo: 'MERMA_EXCEDIDA' } });
    expect((await merma(bodeguero, { productoId: ids.ARE, origen: 'CORTE', cantidad: '0.5' })).json().mensaje).toContain('no admite merma');
    expect(await prisma.alertaAntifraude.count({ where: { tipo: 'MERMA_EXCEDIDA' } })).toBe(antes);
    expect((await merma(bodeguero, { productoId: ids.TOR, origen: 'APERTURA_EMPAQUE', cantidad: '1' })).statusCode).toBe(400);
    expect((await merma(cajero, { productoId: ids.CAB, origen: 'CORTE', cantidad: '1' })).statusCode).toBe(403);
  });
});

describe('Trazabilidad por número de serie (RF-09)', () => {
  it('busca series y emite el certificado con su historia', async () => {
    await ajustar('ROBO', [{ productoId: ids.TAL, sentido: 'SALIDA', cantidad: '1', series: [`S${s}-2`] }]);
    const lista = (await llamar('GET', cajero, `/inventario/series?q=s${s.toLowerCase()}`)).json();
    expect(lista.elementos.map((x: { numero: string; estado: string }) => `${x.numero}:${x.estado}`)).toEqual([`S${s}-1:EN_STOCK`, `S${s}-2:DADA_DE_BAJA`]);
    expect((await llamar('GET', cajero, `/inventario/series?productoId=${ids.TAL}&estado=EN_STOCK`)).json().elementos).toHaveLength(1);
    expect((await llamar('GET', cajero, '/inventario/series')).statusCode).toBe(400);

    const id = lista.elementos[1].id;
    const cert = (await llamar('GET', cajero, `/inventario/series/${id}`)).json();
    expect(cert).toMatchObject({ numero: `S${s}-2`, estado: 'DADA_DE_BAJA', bodega: null, producto: { sku: `TAL-${s}`, garantiaDias: 365 }, sucursal: { nombre: expect.any(String) } });
    expect(cert.movimientos.map((m: { estadoAnterior: string | null; estadoNuevo: string; documento: { tipo: string } }) => [m.estadoAnterior, m.estadoNuevo, m.documento.tipo])).toEqual([
      [null, 'EN_STOCK', 'AJUSTE'],
      ['EN_STOCK', 'DADA_DE_BAJA', 'AJUSTE'],
    ]);
    expect((await llamar('GET', cajero, `/inventario/series/${randomUUID()}`)).statusCode).toBe(404);
  });
});