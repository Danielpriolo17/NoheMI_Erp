/**
 * E2E · RF-10 · Traslados entre sucursales sobre PostgreSQL y Redis reales: bodega virtual En
 * Tránsito, conteo ciego en el destino, faltantes a Investigación con cuenta a cargo del
 * transportador, segregación de funciones, anulación y vencidos.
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
let bodegaOrigen: Cookies;
let bodegaDestino: Cookies;
let transportador: Cookies;
let contador: Cookies;
let cajero: Cookies;
let transportadorId: string;
let gerenteId: string;
let origenId: string;
let destinoId: string;
let sucursalDestinoId: string;
let tr1: string;
const ids: Record<string, string> = {};
const sucursales: string[] = [];

async function sesion(rol: string): Promise<[Cookies, string]> {
  const username = `tr_${randomUUID().slice(0, 8)}`;
  const r = await prisma.rol.findUniqueOrThrow({ where: { codigo: rol } });
  const u = await prisma.usuario.create({
    data: { username, nombre_completo: `Prueba ${rol}`, password_hash: await new Argon2Hasher().generar(CLAVE), debe_cambiar_clave: false, usuario_rol_usuario: { create: { rol_id: r.id } } },
  });
  const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', headers: ORIGEN, payload: { username, password: CLAVE } });
  return [{ nh_sesion: login.cookies.find((c) => c.name === 'nh_sesion')?.value ?? '' }, u.id];
}

const llamar = (metodo: 'GET' | 'POST', cookies: Cookies, url: string, payload?: object) =>
  app.inject({ method: metodo, url: `/api/v1${url}`, headers: ORIGEN, cookies, ...(payload ? { payload } : {}) });

async function ajustar(bodegaId: string, motivo: string, lineas: object[], costos: object[] = []) {
  const r = await llamar('POST', bodegaOrigen, '/inventario/ajustes', { bodegaId, motivo, justificacion: 'Preparación de la prueba de traslados', lineas });
  expect(r.statusCode).toBe(201);
  expect((await llamar('POST', gerente, `/inventario/ajustes/${r.json().id}/aprobar`, { costos })).statusCode).toBe(204);
}
const saldo = async (clave: string, bodegaId: string) =>
  (await prisma.inventarioSaldo.findUnique({ where: { producto_id_bodega_id: { producto_id: ids[clave] as string, bodega_id: bodegaId } } }))?.disponible.toString() ?? '0';
const virtual = async (tipo: 'TRANSITO' | 'INVESTIGACION') => (await prisma.bodega.findFirstOrThrow({ where: { sucursal_id: sucursalDestinoId, tipo } })).id;
const despacho = (lineas: object[], extra: object = {}) =>
  llamar('POST', bodegaOrigen, '/inventario/traslados', { bodegaOrigenId: origenId, bodegaDestinoId: destinoId, responsableTransporteId: transportadorId, lineas, ...extra });

beforeAll(async () => {
  const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = modulo.createNestApplication<NestFastifyApplication>(new FastifyAdapter({ genReqId: () => randomUUID() }));
  await configurarApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  prisma = crearPrismaClient({ connectionString: process.env.DATABASE_URL as string });
  [gerente, gerenteId] = await sesion('ADMIN');
  [bodegaOrigen] = await sesion('BODEGUERO');
  [bodegaDestino] = await sesion('BODEGUERO');
  [transportador, transportadorId] = await sesion('DESPACHADOR');
  [contador] = await sesion('CONTADOR');
  [cajero] = await sesion('CAJERO');

  // Dos sedes propias: las bodegas virtuales de la sede destino nacen con el primer traslado
  const sede = async (letra: string, tipo: 'ALMACEN' | 'MOSTRADOR') => {
    const suc = await prisma.sucursal.create({ data: { codigo: `${letra}${s}`, nombre: `Sede ${letra} ${s}` } });
    sucursales.push(suc.id);
    const b = await prisma.bodega.create({ data: { sucursal_id: suc.id, codigo: `${letra}${s}-${tipo.slice(0, 3)}`, nombre: `${tipo === 'ALMACEN' ? 'Almacén' : 'Mostrador'} ${letra}`, tipo } });
    return [suc.id, b.id] as const;
  };
  [, origenId] = await sede('O', 'ALMACEN');
  [sucursalDestinoId, destinoId] = await sede('D', 'MOSTRADOR');

  const m = (await llamar('GET', gerente, '/catalogo/maestros')).json() as { unidades: { id: string; codigo: string }[]; impuestos: { id: string; codigo: string }[] };
  const U = Object.fromEntries(m.unidades.map((u) => [u.codigo, u.id])) as Record<string, string>;
  const iva = m.impuestos.find((i) => i.codigo === 'IVA19')?.id;
  const categoria = (await llamar('POST', gerente, '/catalogo/categorias', { codigo: `T${s}`, nombre: `Traslados ${s}` })).json().id;
  for (const [clave, unidad, extra] of [
    ['CAB', 'M', {}],
    ['TAL', 'UND', { controlaSerie: true, garantiaDias: 365 }],
  ] as const) {
    const r = await llamar('POST', gerente, '/catalogo/productos', {
      sku: `${clave}-${s}`,
      nombre: `${clave} traslado ${s}`,
      categoriaId: categoria,
      unidadBaseId: U[unidad],
      impuestoId: iva,
      presentaciones: [{ unidadId: U[unidad], factor: '1', esCompra: true, esVenta: true, predeterminadaVenta: true, codigos: [] }],
      ...extra,
    });
    expect(r.statusCode).toBe(201);
    ids[clave] = r.json().id;
  }
  await ajustar(
    origenId,
    'INVENTARIO_INICIAL',
    [
      { productoId: ids.CAB, sentido: 'ENTRADA', cantidad: '500' },
      { productoId: ids.TAL, sentido: 'ENTRADA', cantidad: '3', series: [`T${s}-1`, `T${s}-2`, `T${s}-3`] },
    ],
    [
      { productoId: ids.CAB, costoUnitario: '2500' },
      { productoId: ids.TAL, costoUnitario: '350000' },
    ],
  );
});

afterAll(async () => {
  await prisma.traslado.updateMany({ where: { bodega_origen_id: origenId, estado: 'EN_TRANSITO' }, data: { estado: 'ANULADO' } });
  for (const bodegaId of [origenId, destinoId]) {
    const saldos = await prisma.inventarioSaldo.findMany({ where: { bodega_id: bodegaId, disponible: { gt: 0 } } });
    for (const x of saldos) {
      const series = await prisma.serie.findMany({ where: { producto_id: x.producto_id, bodega_id: bodegaId, estado: 'EN_STOCK' }, select: { numero: true } });
      await ajustar(bodegaId, 'ERROR_DIGITACION', [{ productoId: x.producto_id, sentido: 'SALIDA', cantidad: x.disponible.toString(), series: series.map((y) => y.numero) }]);
    }
  }
  await prisma.producto.updateMany({ where: { id: { in: Object.values(ids) } }, data: { estado: 'INACTIVO' } });
  await prisma.bodega.updateMany({ where: { sucursal_id: { in: sucursales } }, data: { estado: 'INACTIVO' } });
  await prisma.sucursal.updateMany({ where: { id: { in: sucursales } }, data: { estado: 'INACTIVO' } });
  await app.close();
  await prisma.$disconnect();
});

describe('Traslados entre sucursales (RF-10)', () => {
  it('valida el despacho: permisos, bodegas, existencias y series', async () => {
    expect((await llamar('POST', cajero, '/inventario/traslados', {})).statusCode).toBe(403);
    expect((await despacho([{ productoId: ids.CAB, cantidadBase: '1' }], { bodegaDestinoId: origenId })).json().campos[0].ruta).toBe('bodegaDestinoId');
    expect((await despacho([{ productoId: ids.CAB, cantidadBase: '600' }])).json().codigo).toBe('STOCK_INSUFICIENTE');
    expect((await despacho([{ productoId: ids.TAL, cantidadBase: '1', series: ['NO-EXISTE'] }])).json().mensaje).toContain('no está en stock en la bodega origen');
    expect((await despacho([{ productoId: ids.TAL, cantidadBase: '2', series: [`T${s}-1`] }])).json().mensaje).toContain('registre 2 número(s) de serie');
    const responsables = (await llamar('GET', bodegaOrigen, `/inventario/traslados/responsables?q=${(await prisma.usuario.findUniqueOrThrow({ where: { id: transportadorId } })).username}`)).json();
    expect(responsables.length).toBeLessThanOrEqual(50);
    expect(responsables.find((u: { id: string }) => u.id === transportadorId)).toMatchObject({ nombre: 'Prueba DESPACHADOR' });
  });

  it('despacha del origen a la bodega virtual En Tránsito sin alterar el costo promedio', async () => {
    const r = await despacho(
      [
        { productoId: ids.CAB, cantidadBase: '120.5' },
        { productoId: ids.TAL, cantidadBase: '2', series: [`t${s}-1`, `T${s}-2`] },
      ],
      { transportador: 'Transportes La 80', vehiculoPlaca: 'abc-123' },
    );
    expect(r.statusCode).toBe(201);
    expect(r.json().numero).toMatch(/^TR-\d{6}$/);
    tr1 = r.json().id;
    const t = await prisma.traslado.findUniqueOrThrow({ where: { id: tr1 } });
    expect((t.limite_confirmacion.getTime() - t.despachado_en.getTime()) / 3_600_000).toBe(48);
    expect(t.vehiculo_placa).toBe('ABC-123');

    const transito = await virtual('TRANSITO');
    expect(await prisma.bodega.findUniqueOrThrow({ where: { id: transito } })).toMatchObject({ codigo: `D${s}-TRA`, es_virtual: true, permite_facturacion: false });
    expect([await saldo('CAB', origenId), await saldo('CAB', transito), await saldo('TAL', transito)]).toEqual(['379.5', '120.5', '2']);
    expect((await prisma.producto.findUniqueOrThrow({ where: { id: ids.CAB } })).cpp.toString()).toBe('2500');
    expect((await prisma.serie.findUniqueOrThrow({ where: { producto_id_numero: { producto_id: ids.TAL as string, numero: `T${s}-1` } } })).bodega_id).toBe(transito);
    const kardex = await prisma.kardexMovimiento.findMany({ where: { documento_tipo: 'TRASLADO', documento_id: tr1 }, orderBy: { id: 'asc' } });
    expect(kardex.map((k) => k.tipo)).toEqual(['SALIDA_TRASLADO', 'ENTRADA_TRASLADO', 'SALIDA_TRASLADO', 'ENTRADA_TRASLADO']);
  });

  it('el destino cuenta a ciegas; despachador y contabilidad ven lo enviado', async () => {
    const ciega = (await llamar('GET', bodegaDestino, `/inventario/traslados/${tr1}`)).json();
    expect(ciega).toMatchObject({ ciega: true, estado: 'EN_TRANSITO', vencido: false, transportador: 'Transportes La 80' });
    expect(ciega.lineasDetalle[0]).not.toHaveProperty('enviadaBase');
    expect(ciega).not.toHaveProperty('valor');
    const propia = (await llamar('GET', bodegaOrigen, `/inventario/traslados/${tr1}`)).json();
    expect(propia.ciega).toBe(false);
    expect(propia.lineasDetalle.find((l: { producto: { sku: string } }) => l.producto.sku === `CAB-${s}`)).toMatchObject({ enviadaBase: '120.5', recibidaBase: null });
    expect((await llamar('GET', contador, `/inventario/traslados/${tr1}`)).json()).toMatchObject({ ciega: false, valor: '1001250' });
  });

  it('ni quien despacha ni quien transporta confirman la recepción', async () => {
    const conteo = { lineas: [{ productoId: ids.CAB, recibidaBase: '120.5' }] };
    expect((await llamar('POST', bodegaOrigen, `/inventario/traslados/${tr1}/recibir`, conteo)).json().codigo).toBe('SOD');
    expect((await llamar('POST', transportador, `/inventario/traslados/${tr1}/recibir`, conteo)).json().mensaje).toContain('responsable del transporte');
    expect((await llamar('POST', bodegaDestino, `/inventario/traslados/${tr1}/recibir`, { lineas: [{ productoId: ids.CAB, recibidaBase: '121' }] })).json().mensaje).toContain('más de lo que salió');
    expect((await llamar('POST', bodegaDestino, `/inventario/traslados/${tr1}/recibir`, { lineas: [{ productoId: ids.TAL, recibidaBase: '1', series: ['OTRA'] }] })).json().mensaje).toContain(
      'no viene en este traslado',
    );
  });

  it('lo que no llega queda en Investigación a cargo del transportador', async () => {
    const r = await llamar('POST', bodegaDestino, `/inventario/traslados/${tr1}/recibir`, {
      lineas: [
        { productoId: ids.CAB, recibidaBase: '118' },
        { productoId: ids.TAL, recibidaBase: '1', series: [`T${s}-2`] },
      ],
    });
    expect(r.json()).toEqual({ estado: 'RECIBIDO_CON_DIFERENCIA', productosConFaltante: 2 });
    const [transito, investigacion] = [await virtual('TRANSITO'), await virtual('INVESTIGACION')];
    expect([await saldo('CAB', destinoId), await saldo('TAL', destinoId), await saldo('CAB', transito), await saldo('CAB', investigacion), await saldo('TAL', investigacion)]).toEqual([
      '118',
      '1',
      '0',
      '2.5',
      '1',
    ]);
    const d = (await llamar('GET', gerente, `/inventario/traslados/${tr1}`)).json();
    expect(d).toMatchObject({ estado: 'RECIBIDO_CON_DIFERENCIA', recibidoPor: 'Prueba BODEGUERO', investigacionesPendientes: 2 });
    expect(d.investigacion.map((c: { producto: { sku: string }; cantidadBase: string; valor: string; series: string[]; responsable: { id: string } }) => [c.producto.sku.split('-')[0], c.cantidadBase, c.valor, c.series, c.responsable.id])).toEqual([
      ['CAB', '2.5', '6250', [], transportadorId],
      ['TAL', '1', '350000', [`T${s}-1`], transportadorId],
    ]);
    expect((await llamar('POST', bodegaDestino, `/inventario/traslados/${tr1}/recibir`, { lineas: [] })).json().codigo).toBe('TRANSICION_INVALIDA');
    await expect(prisma.trasladoLinea.updateMany({ where: { traslado_id: tr1 }, data: { cantidad_recibida_base: 0 } })).rejects.toThrow(/inalterables/);
    expect((await llamar('GET', gerente, '/inventario/traslados/resumen')).json().investigacionesPendientes).toBeGreaterThanOrEqual(2);
  });

  it('gerencia resuelve: lo encontrado entra al destino, lo perdido se da de baja', async () => {
    const [cab, tal] = (await llamar('GET', gerente, `/inventario/traslados/${tr1}`)).json().investigacion as { id: string }[];
    const url = (c: { id: string } | undefined) => `/inventario/traslados/investigaciones/${c?.id}/resolver`;
    expect((await llamar('POST', transportador, url(cab), { decision: 'ENCONTRADO', resolucion: 'Apareció en el camión' })).statusCode).toBe(403);
    expect((await llamar('POST', gerente, url(cab), { decision: 'ENCONTRADO', resolucion: 'corto' })).statusCode).toBe(400);
    expect((await llamar('POST', gerente, url(cab), { decision: 'CARGO_RESPONSABLE', resolucion: 'No apareció: se descuenta al transportador' })).statusCode).toBe(204);
    expect((await llamar('POST', gerente, url(tal), { decision: 'ENCONTRADO', resolucion: 'Estaba bajo la carpa del vehículo' })).statusCode).toBe(204);
    expect((await llamar('POST', gerente, url(tal), { decision: 'ENCONTRADO', resolucion: 'Estaba bajo la carpa del vehículo' })).json().codigo).toBe('TRANSICION_INVALIDA');

    const investigacion = await virtual('INVESTIGACION');
    expect([await saldo('CAB', investigacion), await saldo('TAL', investigacion), await saldo('TAL', destinoId)]).toEqual(['0', '0', '2']);
    const serie = await prisma.serie.findUniqueOrThrow({ where: { producto_id_numero: { producto_id: ids.TAL as string, numero: `T${s}-1` } } });
    expect(serie).toMatchObject({ bodega_id: destinoId, estado: 'EN_STOCK' });
    const cuentas = (await llamar('GET', contador, '/inventario/traslados/investigaciones?estado=RESUELTAS')).json().elementos.filter((c: { traslado: { id: string } }) => c.traslado.id === tr1);
    expect(cuentas.map((c: { estado: string; resueltaPor: string }) => `${c.estado}:${c.resueltaPor}`).sort()).toEqual(['APROBADO:Prueba ADMIN', 'RECHAZADO:Prueba ADMIN']);
    expect(await prisma.kardexMovimiento.count({ where: { documento_id: tr1, tipo: 'SALIDA_AJUSTE' } })).toBe(1);
  });

  it('anular devuelve al origen y el responsable no resuelve su propio faltante', async () => {
    const r = await despacho([{ productoId: ids.CAB, cantidadBase: '10' }], { responsableTransporteId: gerenteId });
    expect(await saldo('CAB', origenId)).toBe('369.5');
    expect((await llamar('POST', bodegaOrigen, `/inventario/traslados/${r.json().id}/anular`, { motivo: 'Despacho equivocado' })).statusCode).toBe(403);
    expect((await llamar('POST', gerente, `/inventario/traslados/${r.json().id}/anular`, { motivo: 'Despacho a la sede equivocada' })).statusCode).toBe(204);
    expect(await saldo('CAB', origenId)).toBe('379.5');
    expect((await llamar('GET', gerente, `/inventario/traslados/${r.json().id}`)).json()).toMatchObject({ estado: 'ANULADO', observacion: 'Anulado: Despacho a la sede equivocada' });
    expect((await llamar('POST', bodegaDestino, `/inventario/traslados/${r.json().id}/recibir`, { lineas: [] })).json().codigo).toBe('TRANSICION_INVALIDA');

    // El gerente que transportó no resuelve el faltante de su propio traslado
    const t2 = await despacho([{ productoId: ids.CAB, cantidadBase: '5' }], { responsableTransporteId: gerenteId });
    await llamar('POST', bodegaDestino, `/inventario/traslados/${t2.json().id}/recibir`, { lineas: [{ productoId: ids.CAB, recibidaBase: '4' }] });
    const [c] = (await llamar('GET', gerente, `/inventario/traslados/${t2.json().id}`)).json().investigacion;
    expect((await llamar('POST', gerente, `/inventario/traslados/investigaciones/${c.id}/resolver`, { decision: 'ENCONTRADO', resolucion: 'Lo encontré yo mismo en el camión' })).json().codigo).toBe('SOD');
    // Otro gerente sí lo resuelve: la prueba no deja faltantes pendientes en la campana
    const [otroGerente] = await sesion('ADMIN');
    expect((await llamar('POST', otroGerente, `/inventario/traslados/investigaciones/${c.id}/resolver`, { decision: 'ENCONTRADO', resolucion: 'Apareció en la bodega de destino' })).statusCode).toBe(204);
  });

  it('alerta los traslados no confirmados a tiempo', async () => {
    const vencido = await prisma.traslado.create({
      data: {
        numero: `TRV-${s}`,
        bodega_origen_id: origenId,
        bodega_destino_id: destinoId,
        bodega_transito_id: await virtual('TRANSITO'),
        despachado_por_id: transportadorId,
        responsable_transporte_id: transportadorId,
        despachado_en: new Date(Date.now() - 72 * 3_600_000),
        limite_confirmacion: new Date(Date.now() - 24 * 3_600_000),
        fecha_contable: new Date(new Date().toISOString().slice(0, 10)),
      },
    });
    const lista = (await llamar('GET', bodegaDestino, `/inventario/traslados?estado=VENCIDOS&q=TRV-${s}`)).json();
    expect(lista.elementos).toEqual([expect.objectContaining({ id: vencido.id, vencido: true })]);
    expect((await llamar('GET', bodegaDestino, '/inventario/traslados/resumen')).json().vencidos).toBeGreaterThanOrEqual(1);
    expect((await llamar('GET', cajero, '/inventario/traslados/resumen')).statusCode).toBe(403);
    await prisma.traslado.update({ where: { id: vencido.id }, data: { estado: 'ANULADO' } });
  });
});