/**
 * E2E · RF-11 · Conteos cíclicos ABC sobre PostgreSQL y Redis reales: corte con saldo congelado
 * mientras la operación sigue, conteo ciego, reconteo automático por otra persona, aprobación con
 * motivo tipificado hacia el Kardex, IRA, anulación, conteo urgente (CB-02) e inmutabilidad.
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
let aprobador: Cookies;
let contador1: Cookies;
let contador2: Cookies;
let lector: Cookies;
let cajero: Cookies;
let sucursalId: string;
let bodegaId: string;
let cc1: string;
const ids: Record<string, string> = {};

async function sesion(rol: string): Promise<[Cookies, string]> {
  const username = `cc_${randomUUID().slice(0, 8)}`;
  const r = await prisma.rol.findUniqueOrThrow({ where: { codigo: rol } });
  const u = await prisma.usuario.create({
    data: { username, nombre_completo: `Prueba ${rol}`, password_hash: await new Argon2Hasher().generar(CLAVE), debe_cambiar_clave: false, usuario_rol_usuario: { create: { rol_id: r.id } } },
  });
  const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', headers: ORIGEN, payload: { username, password: CLAVE } });
  return [{ nh_sesion: login.cookies.find((c) => c.name === 'nh_sesion')?.value ?? '' }, u.id];
}

const llamar = (metodo: 'GET' | 'POST' | 'PUT', cookies: Cookies, url: string, payload?: object) =>
  app.inject({ method: metodo, url: `/api/v1${url}`, headers: ORIGEN, cookies, ...(payload ? { payload } : {}) });

async function ajustar(motivo: string, lineas: object[], costos: object[] = []) {
  const r = await llamar('POST', contador1, '/inventario/ajustes', { bodegaId, motivo, justificacion: 'Preparación de la prueba de conteos', lineas });
  expect(r.statusCode).toBe(201);
  expect((await llamar('POST', gerente, `/inventario/ajustes/${r.json().id}/aprobar`, { costos })).statusCode).toBe(204);
}
const saldo = async (clave: string) =>
  (await prisma.inventarioSaldo.findUnique({ where: { producto_id_bodega_id: { producto_id: ids[clave] as string, bodega_id: bodegaId } } }))?.fisico.toString() ?? '0';
type Linea = { id: string; producto: { id: string }; conteo1?: string | null; teorico1?: string | null; congelado?: string; diferencia?: string | null };
const lineaDe = (detalle: { lineasDetalle: Linea[] }, clave: string) => detalle.lineasDetalle.find((l) => l.producto.id === ids[clave]) as Linea;
const contar = (quien: Cookies, conteoId: string, lineaId: string, cantidadBase: string, series: string[] = []) =>
  llamar('PUT', quien, `/inventario/conteos/${conteoId}/lineas/${lineaId}`, { cantidadBase, series });

beforeAll(async () => {
  const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = modulo.createNestApplication<NestFastifyApplication>(new FastifyAdapter({ genReqId: () => randomUUID() }));
  await configurarApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  prisma = crearPrismaClient({ connectionString: process.env.DATABASE_URL as string });
  [gerente] = await sesion('ADMIN');
  [aprobador] = await sesion('ADMIN');
  [contador1] = await sesion('BODEGUERO');
  [contador2] = await sesion('BODEGUERO');
  [lector] = await sesion('CONTADOR');
  [cajero] = await sesion('CAJERO');

  const suc = await prisma.sucursal.create({ data: { codigo: `C${s}`, nombre: `Sede conteo ${s}` } });
  sucursalId = suc.id;
  bodegaId = (await prisma.bodega.create({ data: { sucursal_id: suc.id, codigo: `C${s}-ALM`, nombre: 'Almacén conteo', tipo: 'ALMACEN' } })).id;

  const m = (await llamar('GET', gerente, '/catalogo/maestros')).json() as { unidades: { id: string; codigo: string }[]; impuestos: { id: string; codigo: string }[] };
  const U = Object.fromEntries(m.unidades.map((u) => [u.codigo, u.id])) as Record<string, string>;
  const iva = m.impuestos.find((i) => i.codigo === 'IVA19')?.id;
  const categoria = (await llamar('POST', gerente, '/catalogo/categorias', { codigo: `K${s}`, nombre: `Conteos ${s}` })).json().id as string;
  // Tolerancia de reconteo de la categoría: 2 %
  await prisma.categoria.update({ where: { id: categoria }, data: { tolerancia_conteo_pct: 2 } });
  for (const [clave, unidad, extra] of [
    ['CAB', 'M', {}],
    ['TOR', 'UND', {}],
    ['TAL', 'UND', { controlaSerie: true, garantiaDias: 365 }],
    ['NUE', 'UND', {}],
  ] as const) {
    const r = await llamar('POST', gerente, '/catalogo/productos', {
      sku: `${clave}-${s}`,
      nombre: `${clave} conteo ${s}`,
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
    'INVENTARIO_INICIAL',
    [
      { productoId: ids.CAB, sentido: 'ENTRADA', cantidad: '500' },
      { productoId: ids.TOR, sentido: 'ENTRADA', cantidad: '100' },
      { productoId: ids.TAL, sentido: 'ENTRADA', cantidad: '3', series: [`K${s}-1`, `K${s}-2`, `K${s}-3`] },
    ],
    [
      { productoId: ids.CAB, costoUnitario: '2500' },
      { productoId: ids.TOR, costoUnitario: '300' },
      { productoId: ids.TAL, costoUnitario: '350000' },
    ],
  );
});

afterAll(async () => {
  await prisma.conteoCiclico.updateMany({
    where: { bodega_id: bodegaId, estado: { in: ['EN_CONTEO', 'EN_RECONTEO', 'PENDIENTE_APROBACION'] } },
    data: { estado: 'ANULADO', observacion: 'Limpieza de la prueba de conteos' },
  });
  const saldos = await prisma.inventarioSaldo.findMany({ where: { bodega_id: bodegaId, disponible: { gt: 0 } } });
  for (const x of saldos) {
    const series = await prisma.serie.findMany({ where: { producto_id: x.producto_id, bodega_id: bodegaId, estado: 'EN_STOCK' }, select: { numero: true } });
    await ajustar('ERROR_DIGITACION', [{ productoId: x.producto_id, sentido: 'SALIDA', cantidad: x.disponible.toString(), series: series.map((y) => y.numero) }]);
  }
  await prisma.producto.updateMany({ where: { id: { in: Object.values(ids) } }, data: { estado: 'INACTIVO' } });
  await prisma.bodega.updateMany({ where: { sucursal_id: sucursalId }, data: { estado: 'INACTIVO' } });
  await prisma.sucursal.update({ where: { id: sucursalId }, data: { estado: 'INACTIVO' } });
  await app.close();
  await prisma.$disconnect();
});

describe('Conteos cíclicos ABC (RF-11)', () => {
  it('valida permisos y alcance, y muestra la vista previa', async () => {
    expect((await llamar('GET', cajero, '/inventario/conteos')).statusCode).toBe(403);
    expect((await llamar('POST', lector, '/inventario/conteos', { bodegaId })).statusCode).toBe(403);
    expect((await llamar('POST', contador1, '/inventario/conteos', { bodegaId, urgente: true })).json().campos[0].ruta).toBe('productoIds');
    expect((await llamar('POST', contador1, '/inventario/conteos/vista-previa', { bodegaId: randomUUID() })).statusCode).toBe(400);
    const v = (await llamar('POST', contador1, '/inventario/conteos/vista-previa', { bodegaId })).json();
    expect(v).toMatchObject({ productos: 3, enOtroConteo: 0, fueraDelMaximo: 0 });
    expect((await llamar('POST', contador1, '/inventario/conteos/vista-previa', { bodegaId, maxProductos: 2 })).json().fueraDelMaximo).toBe(1);
  });

  it('recalcula la clasificación ABC (solo gerencia)', async () => {
    expect((await llamar('POST', contador1, '/inventario/conteos/abc/recalcular')).statusCode).toBe(403);
    const r = await llamar('POST', gerente, '/inventario/conteos/abc/recalcular');
    expect(r.statusCode).toBe(201);
    expect(['VENTAS', 'INVENTARIO']).toContain(r.json().base);
    const p = await prisma.producto.findMany({ where: { id: { in: [ids.CAB, ids.TOR, ids.TAL] as string[] } }, select: { clasificacion_abc: true } });
    expect(p.every((x) => x.clasificacion_abc !== null)).toBe(true);
  });

  it('el corte congela el saldo y nadie ve el teórico mientras se cuenta', async () => {
    const r = await llamar('POST', gerente, '/inventario/conteos', { bodegaId, productoIds: [ids.CAB, ids.TOR, ids.TAL] });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ lineas: 3, enOtroConteo: 0 });
    cc1 = r.json().id;
    expect(r.json().numero).toMatch(/^CC-\d{6}$/);
    // Los mismos productos no entran a otro conteo abierto de la bodega
    expect((await llamar('POST', gerente, '/inventario/conteos', { bodegaId, productoIds: [ids.CAB] })).json().mensaje).toContain('otro conteo abierto');

    for (const quien of [contador1, gerente]) {
      const d = (await llamar('GET', quien, `/inventario/conteos/${cc1}`)).json();
      expect(d.ciega).toBe(true);
      expect(d.lineasDetalle).toHaveLength(3);
      expect(d.lineasDetalle.every((l: Linea) => l.congelado === undefined && l.teorico1 === undefined)).toBe(true);
    }
    const lineas = await prisma.conteoLinea.findMany({ where: { conteo_id: cc1 }, select: { producto_id: true, saldo_congelado: true } });
    expect(lineas.find((l) => l.producto_id === ids.CAB)?.saldo_congelado.toString()).toBe('500');
  });

  it('primer conteo ciego: el teórico incluye lo movido después del corte; lo fuera de tolerancia va a reconteo', async () => {
    // La operación sigue: salen 10 m de cable después del corte
    await ajustar('ERROR_DIGITACION', [{ productoId: ids.CAB, sentido: 'SALIDA', cantidad: '10' }]);
    const d = (await llamar('GET', contador1, `/inventario/conteos/${cc1}`)).json();
    const [cab, tor, tal] = (['CAB', 'TOR', 'TAL'] as const).map((k) => lineaDe(d, k).id);

    expect((await contar(contador1, cc1, tor as string, '1.5')).json().codigo).toBe('DECIMALES_NO_PERMITIDOS');
    expect((await contar(contador1, cc1, tal as string, '2', [`K${s}-1`])).statusCode).toBe(400);
    expect((await contar(contador1, cc1, cab as string, '490')).statusCode).toBe(204);
    expect((await contar(contador2, cc1, cab as string, '480')).statusCode).toBe(409);
    expect((await contar(contador1, cc1, tor as string, '90')).statusCode).toBe(204);
    expect((await llamar('POST', contador1, `/inventario/conteos/${cc1}/terminar`)).json().mensaje).toContain('Falta 1 producto por contar');
    expect((await contar(contador1, cc1, tal as string, '2', [`K${s}-1`, `K${s}-2`])).statusCode).toBe(204);

    // Producto encontrado que no estaba en la lista (sin saldo ni costo)
    const nue = await llamar('POST', contador1, `/inventario/conteos/${cc1}/lineas`, { productoId: ids.NUE });
    expect(nue.statusCode).toBe(201);
    expect((await contar(contador1, cc1, nue.json().lineaId, '5')).statusCode).toBe(204);

    const t = await llamar('POST', contador1, `/inventario/conteos/${cc1}/terminar`);
    expect(t.json()).toEqual({ estado: 'EN_RECONTEO', aReconteo: 3 });
    const fila = await prisma.conteoLinea.findFirstOrThrow({ where: { conteo_id: cc1, producto_id: ids.CAB } });
    expect([fila.teorico_1?.toString(), fila.diferencia_final?.toString(), fila.exacta]).toEqual(['490', '0', true]);
  });

  it('reconteo ciego por otra persona: no ve el primer conteo', async () => {
    const d = (await llamar('GET', contador2, `/inventario/conteos/${cc1}`)).json();
    expect(d.estado).toBe('EN_RECONTEO');
    const tor = lineaDe(d, 'TOR');
    expect(tor.conteo1).toBeUndefined();
    expect((await contar(contador1, cc1, tor.id, '95')).json().codigo).toBe('SOD');
    expect((await contar(contador2, cc1, lineaDe(d, 'CAB').id, '490')).json().mensaje).toContain('no requiere reconteo');
    expect((await contar(contador2, cc1, tor.id, '95')).statusCode).toBe(204);
    expect((await contar(contador2, cc1, lineaDe(d, 'TAL').id, '2', [`K${s}-1`, `K${s}-2`])).statusCode).toBe(204);
    expect((await contar(contador2, cc1, lineaDe(d, 'NUE').id, '5')).statusCode).toBe(204);
    expect((await llamar('POST', contador2, `/inventario/conteos/${cc1}/terminar`)).json()).toEqual({ estado: 'PENDIENTE_APROBACION', aReconteo: 0 });
    // Ya cerrada la ronda, nadie cambia lo contado
    expect((await contar(contador2, cc1, tor.id, '100')).statusCode).toBe(409);
  });

  it('aprueba con motivo tipificado: un ajuste por motivo directo al Kardex y su IRA', async () => {
    const d = (await llamar('GET', aprobador, `/inventario/conteos/${cc1}`)).json();
    expect(d.ciega).toBe(false);
    expect(lineaDe(d, 'TOR')).toMatchObject({ congelado: '100', diferencia: '-5' });
    expect((await llamar('GET', contador1, `/inventario/conteos/${cc1}`)).json().ciega).toBe(true);

    const [tor, tal] = (['TOR', 'TAL'] as const).map((k) => lineaDe(d, k).id);
    const cuerpo = { justificacion: 'Diferencias revisadas con el jefe de bodega', motivos: [{ lineaId: tor, motivo: 'ROBO' }, { lineaId: tal, motivo: 'ROTURA' }] };
    expect((await llamar('POST', gerente, `/inventario/conteos/${cc1}/aprobar`, cuerpo)).json().codigo).toBe('SOD');
    expect((await llamar('POST', contador1, `/inventario/conteos/${cc1}/aprobar`, cuerpo)).statusCode).toBe(403);
    expect((await llamar('POST', aprobador, `/inventario/conteos/${cc1}/aprobar`, { ...cuerpo, motivos: [] })).json().mensaje).toContain('motivo del faltante');
    expect((await llamar('POST', aprobador, `/inventario/conteos/${cc1}/aprobar`, cuerpo)).json().mensaje).toContain('Asigne el costo unitario del sobrante');
    const r = await llamar('POST', aprobador, `/inventario/conteos/${cc1}/aprobar`, { ...cuerpo, costos: [{ productoId: ids.NUE, costoUnitario: '1200' }] });
    expect(r.statusCode).toBe(204);

    expect([await saldo('CAB'), await saldo('TOR'), await saldo('TAL'), await saldo('NUE')]).toEqual(['490', '95', '2', '5']);
    expect((await prisma.serie.findFirstOrThrow({ where: { numero: `K${s}-3` } })).estado).toBe('DADA_DE_BAJA');
    const ajustes = await prisma.ajusteInventario.findMany({ where: { conteo_id: cc1 }, select: { motivo: true, estado: true, id: true } });
    expect(ajustes.map((a) => `${a.motivo}:${a.estado}`).sort()).toEqual(['ERROR_DIGITACION:APROBADO', 'ROBO:APROBADO', 'ROTURA:APROBADO']);
    expect((await llamar('GET', aprobador, `/inventario/ajustes/${ajustes[0]?.id}`)).json().conteo.id).toBe(cc1);

    const final = (await llamar('GET', aprobador, `/inventario/conteos/${cc1}`)).json();
    expect(final).toMatchObject({ estado: 'APROBADO', ira: '25.00', valorFaltantes: '351500.00', valorSobrantes: '6000.00', valorNeto: '-345500.00' });
    expect(final.ajustes).toHaveLength(3);
    // Después de aprobar el conteo es historia: también lo ve quien contó
    expect((await llamar('GET', contador1, `/inventario/conteos/${cc1}`)).json().ciega).toBe(false);

    const informe = (await llamar('GET', aprobador, `/inventario/conteos/informe?bodegaId=${bodegaId}`)).json();
    expect(informe).toMatchObject({ conteos: 1, lineas: 4, exactas: 1, ira: '25.00', valorFaltantes: '351500.00' });
  });

  it('el conteo aprobado es inalterable y la anulación exige motivo', async () => {
    await expect(prisma.conteoLinea.updateMany({ where: { conteo_id: cc1 }, data: { conteo_1: 1 } })).rejects.toThrow();
    const c = await llamar('POST', contador1, '/inventario/conteos', { bodegaId, productoIds: [ids.TOR] });
    expect(c.statusCode).toBe(201);
    expect((await llamar('POST', contador1, `/inventario/conteos/${c.json().id}/anular`, { motivo: 'Se contó por error' })).statusCode).toBe(403);
    expect((await llamar('POST', aprobador, `/inventario/conteos/${c.json().id}/anular`, { motivo: 'corto' })).statusCode).toBe(400);
    expect((await llamar('POST', aprobador, `/inventario/conteos/${c.json().id}/anular`, { motivo: 'Se programó sobre el pasillo equivocado' })).statusCode).toBe(204);
    expect((await llamar('POST', aprobador, `/inventario/conteos/${c.json().id}/anular`, { motivo: 'Se programó sobre el pasillo equivocado' })).statusCode).toBe(409);
  });

  it('CB-02 · el conteo urgente desbloquea la venta del producto al aprobarse', async () => {
    await prisma.inventarioSaldo.update({
      where: { producto_id_bodega_id: { producto_id: ids.CAB as string, bodega_id: bodegaId } },
      data: { bloqueado_venta: true, motivo_bloqueo: 'Stock fantasma reportado en despacho' },
    });
    const c = await llamar('POST', contador1, '/inventario/conteos', { bodegaId, productoIds: [ids.CAB], urgente: true });
    expect(c.statusCode).toBe(201);
    const id = c.json().id as string;
    expect((await llamar('GET', aprobador, '/inventario/conteos/resumen')).json().urgentes).toBeGreaterThanOrEqual(1);
    const d = (await llamar('GET', contador2, `/inventario/conteos/${id}`)).json();
    expect(d.alcance).toBe('Urgente · 1 producto puntual');
    expect((await contar(contador2, id, lineaDe(d, 'CAB').id, '490')).statusCode).toBe(204);
    expect((await llamar('POST', contador2, `/inventario/conteos/${id}/terminar`)).json().estado).toBe('PENDIENTE_APROBACION');
    expect((await llamar('POST', aprobador, `/inventario/conteos/${id}/aprobar`, { justificacion: 'El físico coincide: no hay stock fantasma' })).statusCode).toBe(204);
    const sal = await prisma.inventarioSaldo.findUniqueOrThrow({ where: { producto_id_bodega_id: { producto_id: ids.CAB as string, bodega_id: bodegaId } } });
    expect([sal.bloqueado_venta, sal.motivo_bloqueo]).toEqual([false, null]);
    expect(await prisma.ajusteInventario.count({ where: { conteo_id: id } })).toBe(0);
  });
});