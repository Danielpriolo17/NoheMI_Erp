/**
 * E2E · RF-08 · Proveedores y órdenes de compra sobre PostgreSQL y Redis reales:
 * NIT con DV, ciclo de vida de la OC, segregación de funciones, vista ciega y costos ocultos.
 */
import { randomInt, randomUUID } from 'node:crypto';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { crearPrismaClient, type PrismaClient } from '@nohemi/db';
import { digitoVerificacion } from '@nohemi/domain-core';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/app.setup';
import { Argon2Hasher } from '../src/modulos/identidad/infraestructura/argon2.hasher';

const ORIGEN = { origin: 'http://localhost:3000' };
const CLAVE = 'ClaveDePrueba#2026';
const s = randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();
const nit = String(randomInt(800_000_000, 999_999_999));

type Cookies = Record<string, string>;
let app: NestFastifyApplication;
let prisma: PrismaClient;
let gerenteA: Cookies;
let gerenteB: Cookies;
let bodeguero: Cookies;
let contador: Cookies;
let cajero: Cookies;
let almacenId: string;
let mostradorId: string;
let proveedorId: string;
let ocId: string;
const ids: Record<string, string> = {};
const pres: Record<string, string> = {};

async function sesion(rol: string): Promise<Cookies> {
  const username = `oc_${randomUUID().slice(0, 8)}`;
  const r = await prisma.rol.findUniqueOrThrow({ where: { codigo: rol } });
  await prisma.usuario.create({
    data: { username, nombre_completo: `Prueba ${rol}`, password_hash: await new Argon2Hasher().generar(CLAVE), debe_cambiar_clave: false, usuario_rol_usuario: { create: { rol_id: r.id } } },
  });
  const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', headers: ORIGEN, payload: { username, password: CLAVE } });
  return { nh_sesion: login.cookies.find((c) => c.name === 'nh_sesion')?.value ?? '' };
}

const llamar = (metodo: 'GET' | 'POST' | 'PUT', cookies: Cookies, url: string, payload?: object) =>
  app.inject({ method: metodo, url: `/api/v1${url}`, headers: ORIGEN, cookies, ...(payload ? { payload } : {}) });

const lineas = (torCajas = '2') => [
  { productoId: ids.CAB, presentacionId: pres['CAB:ROLLO'], cantidad: '12', costoUnitario: '250000', descuentoPct: '5' },
  { productoId: ids.TOR, presentacionId: pres['TOR:CAJA'], cantidad: torCajas, costoUnitario: '60000' },
];
const nuevaOc = (extra: object = {}) => ({ proveedorId, bodegaId: almacenId, lineas: lineas(), ...extra });

beforeAll(async () => {
  const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = modulo.createNestApplication<NestFastifyApplication>(new FastifyAdapter({ genReqId: () => randomUUID() }));
  await configurarApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  prisma = crearPrismaClient({ connectionString: process.env.DATABASE_URL as string });
  [gerenteA, gerenteB, bodeguero, contador, cajero] = [await sesion('ADMIN'), await sesion('ADMIN'), await sesion('BODEGUERO'), await sesion('CONTADOR'), await sesion('CAJERO')];

  const almacen = await prisma.bodega.findFirstOrThrow({ where: { permite_recepcion: true, es_virtual: false, estado: 'ACTIVO' }, orderBy: { codigo: 'asc' } });
  almacenId = almacen.id;
  mostradorId = (await prisma.bodega.findFirstOrThrow({ where: { permite_recepcion: false, es_virtual: false, estado: 'ACTIVO', sucursal_id: almacen.sucursal_id } })).id;

  const m = (await llamar('GET', gerenteA, '/catalogo/maestros')).json() as { unidades: { id: string; codigo: string }[]; impuestos: { id: string; codigo: string }[]; categorias: { id: string; estado: string }[] };
  const U = Object.fromEntries(m.unidades.map((u) => [u.codigo, u.id])) as Record<string, string>;
  const iva = m.impuestos.find((i) => i.codigo === 'IVA19')?.id;
  const categoria = (await llamar('POST', gerenteA, '/catalogo/categorias', { codigo: `C${s}`, nombre: `Compras ${s}` })).json().id;
  const crear = async (clave: string, unidad: string, compra: { unidad: string; factor: string }) => {
    const r = await llamar('POST', gerenteA, '/catalogo/productos', {
      sku: `${clave}-${s}`,
      nombre: `${clave} compras ${s}`,
      categoriaId: categoria,
      unidadBaseId: U[unidad],
      impuestoId: iva,
      presentaciones: [
        { unidadId: U[unidad], factor: '1', esCompra: false, esVenta: true, predeterminadaVenta: true, codigos: [] },
        { unidadId: U[compra.unidad], factor: compra.factor, esCompra: true, esVenta: false, predeterminadaVenta: false, codigos: [] },
      ],
    });
    expect(r.statusCode).toBe(201);
    ids[clave] = r.json().id;
    for (const p of (await llamar('GET', gerenteA, `/catalogo/productos/${r.json().id}`)).json().presentaciones) pres[`${clave}:${p.unidad.codigo}`] = p.id;
  };
  await crear('CAB', 'M', { unidad: 'ROLLO', factor: '100' });
  await crear('TOR', 'UND', { unidad: 'CAJA', factor: '500' });
});

afterAll(async () => {
  await prisma.ordenCompra.updateMany({ where: { proveedor_id: proveedorId, estado: 'BORRADOR' }, data: { estado: 'ANULADA' } });
  await prisma.proveedor.updateMany({ where: { id: proveedorId }, data: { estado: 'INACTIVO' } });
  await prisma.producto.updateMany({ where: { id: { in: Object.values(ids) } }, data: { estado: 'INACTIVO' } });
  await app.close();
  await prisma.$disconnect();
});

describe('Proveedores (RF-08)', () => {
  const datos = { tipoIdentificacion: 'NIT', razonSocial: `Distribuidora Eléctrica ${s} S.A.S.`, ciudad: 'Medellín', telefono: '604 444 0000', plazoDias: 30, tiempoEntregaDias: 5, descuentoPactadoPct: '5' };

  it('valida el NIT con su dígito de verificación y no duplica proveedores', async () => {
    const dv = digitoVerificacion(nit);
    const malo = await llamar('POST', gerenteA, '/compras/proveedores', { ...datos, numeroIdentificacion: `${nit}-${(Number(dv) + 1) % 10}` });
    expect(malo.statusCode).toBe(400);
    expect(malo.json().mensaje).toBe(`El dígito de verificación no corresponde: para ${nit} es ${dv}`);
    const incoherente = await llamar('POST', gerenteA, '/compras/proveedores', { ...datos, numeroIdentificacion: nit, prontoPagoPct: '2' });
    expect(incoherente.json().campos[0].ruta).toBe('prontoPagoDias');
    expect((await llamar('POST', bodeguero, '/compras/proveedores', { ...datos, numeroIdentificacion: nit })).statusCode).toBe(403);

    const r = await llamar('POST', gerenteA, '/compras/proveedores', { ...datos, numeroIdentificacion: `${nit.slice(0, 3)}.${nit.slice(3, 6)}.${nit.slice(6)}`, responsabilidadesFiscales: ['O-13', 'O-13'] });
    expect(r.statusCode).toBe(201);
    proveedorId = r.json().id;
    expect(r.json().identificacion).toBe(`${nit.slice(0, 3)}.${nit.slice(3, 6)}.${nit.slice(6)}-${dv}`);
    const dup = await llamar('POST', gerenteB, '/compras/proveedores', { ...datos, numeroIdentificacion: nit });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().codigo).toBe('DUPLICADO');
  });

  it('lista, muestra y edita las condiciones comerciales', async () => {
    const lista = (await llamar('GET', contador, `/compras/proveedores?q=${nit.slice(0, 5)}`)).json();
    expect(lista.elementos.find((p: { id: string }) => p.id === proveedorId)).toMatchObject({ razonSocial: datos.razonSocial, plazoDias: 30, ordenesAbiertas: 0 });
    expect((await llamar('GET', bodeguero, `/compras/proveedores?q=${s}`)).statusCode).toBe(200);
    expect((await llamar('GET', cajero, '/compras/proveedores')).statusCode).toBe(403);

    const { tipoIdentificacion: _t, ...edicion } = datos;
    expect((await llamar('PUT', gerenteB, `/compras/proveedores/${proveedorId}`, { ...edicion, estado: 'ACTIVO', email: 'Ventas@Distri.co', prontoPagoPct: '2', prontoPagoDias: 10, responsabilidadesFiscales: ['O-13'] })).statusCode).toBe(204);
    const d = (await llamar('GET', gerenteA, `/compras/proveedores/${proveedorId}`)).json();
    expect(d).toMatchObject({ email: 'ventas@distri.co', prontoPagoPct: '2', prontoPagoDias: 10, responsabilidadesFiscales: ['O-13'], creadoPor: 'Prueba ADMIN', productos: [] });
    expect(await prisma.eventoAuditoria.count({ where: { entidad: 'proveedor', entidad_id: proveedorId } })).toBe(2);
  });
});

describe('Órdenes de compra (RF-08)', () => {
  it('sugiere empaques de compra y costo de partida', async () => {
    const r = (await llamar('GET', gerenteA, `/compras/lineas-sugeridas?proveedorId=${proveedorId}&productoIds=${ids.TOR},${ids.CAB}`)).json();
    expect(r.map((x: { producto: { sku: string } }) => x.producto.sku)).toEqual([`TOR-${s}`, `CAB-${s}`]);
    expect(r[1]).toMatchObject({ presentaciones: [{ codigo: 'ROLLO', factor: '100' }], impuesto: { codigo: 'IVA19' }, costoBase: '0', origenCosto: 'SIN_COSTO' });
    expect((await llamar('GET', bodeguero, `/compras/lineas-sugeridas?productoIds=${ids.CAB}`)).statusCode).toBe(403);
  });

  it('valida bodega, empaque y decimales antes de crear', async () => {
    expect((await llamar('POST', gerenteA, '/compras/ordenes', nuevaOc({ bodegaId: mostradorId }))).json().mensaje).toContain('no está habilitada para recibir compras');
    const base = await llamar('POST', gerenteA, '/compras/ordenes', nuevaOc({ lineas: [{ ...lineas()[1], presentacionId: pres['TOR:UND'] }] }));
    expect(base.json()).toMatchObject({ codigo: 'UM_NO_HABILITADA', detalle: { linea: 1 } });
    expect((await llamar('POST', gerenteA, '/compras/ordenes', nuevaOc({ lineas: [{ ...lineas()[1], cantidad: '0.001' }] }))).json().codigo).toBe('DECIMALES_NO_PERMITIDOS');
    const repetido = await llamar('POST', gerenteA, '/compras/ordenes', nuevaOc({ lineas: [lineas()[0], lineas()[0]] }));
    expect(repetido.json().campos[0].ruta).toBe('lineas.1.productoId');
  });

  it('crea el borrador con totales e IVA, y solo otro gerente lo aprueba', async () => {
    const r = await llamar('POST', gerenteA, '/compras/ordenes', nuevaOc({ observaciones: 'Entregar en muelle 2' }));
    expect(r.statusCode).toBe(201);
    expect(r.json().numero).toMatch(/^OC-\d{6}$/);
    ocId = r.json().id;
    // 12 ROLLO × 250.000 − 5 % = 2.850.000 + IVA 541.500 · 2 CAJA × 60.000 = 120.000 + IVA 22.800
    const d = (await llamar('GET', contador, `/compras/ordenes/${ocId}`)).json();
    expect(d).toMatchObject({ estado: 'BORRADOR', ciega: false, subtotal: '2970000', impuestos: '564300', total: '3534300', avancePct: '0', lineas: 2 });
    expect(d.fechaEsperada).not.toBeNull();
    expect(d.lineasDetalle.find((l: { producto: { sku: string } }) => l.producto.sku === `CAB-${s}`)).toMatchObject({ cantidad: '12', cantidadBase: '1200', subtotal: '2850000', valorImpuesto: '541500' });

    // El bodeguero no conoce borradores
    expect((await llamar('GET', bodeguero, `/compras/ordenes/${ocId}`)).statusCode).toBe(404);

    // Gerente B edita: pasa a ser quien la elaboró y ya no puede aprobarla
    expect((await llamar('PUT', gerenteB, `/compras/ordenes/${ocId}`, nuevaOc({ observaciones: 'Entregar en muelle 2', lineas: lineas('3') }))).statusCode).toBe(204);
    const sod = await llamar('POST', gerenteB, `/compras/ordenes/${ocId}/aprobar`);
    expect(sod.statusCode).toBe(403);
    expect(sod.json().codigo).toBe('SOD');
    expect((await llamar('POST', contador, `/compras/ordenes/${ocId}/aprobar`)).statusCode).toBe(403);
    expect((await llamar('POST', gerenteA, `/compras/ordenes/${ocId}/aprobar`)).statusCode).toBe(204);

    const aprobada = (await llamar('GET', gerenteA, `/compras/ordenes/${ocId}`)).json();
    expect(aprobada).toMatchObject({ estado: 'APROBADA', total: '3605700', aprobadaPor: 'Prueba ADMIN', creadaPor: 'Prueba ADMIN' });
    expect((await llamar('PUT', gerenteA, `/compras/ordenes/${ocId}`, nuevaOc())).json().codigo).toBe('TRANSICION_INVALIDA');
    expect((await llamar('GET', gerenteA, `/compras/proveedores/${proveedorId}`)).json().productos).toHaveLength(2);
  });

  it('la base de datos congela la OC aprobada', async () => {
    await expect(prisma.ordenCompraLinea.updateMany({ where: { orden_compra_id: ocId }, data: { costo_unitario: 1 } })).rejects.toThrow(/inalterables/);
    await expect(prisma.ordenCompra.update({ where: { id: ocId }, data: { total: 1, subtotal: 1, impuestos: 0 } })).rejects.toThrow(/inalterable/);
    await expect(prisma.ordenCompra.update({ where: { id: ocId }, data: { estado: 'BORRADOR' } })).rejects.toThrow(/Transición inválida/);
    // Lo recibido sí puede avanzar (lo usa la recepción ciega del Hito 2.3-B)
    expect((await prisma.ordenCompraLinea.updateMany({ where: { orden_compra_id: ocId, producto_id: ids.TOR }, data: { cantidad_recibida_base: 0 } })).count).toBe(1);
  });

  it('el bodeguero ve la OC por recibir a ciegas: ítems sin cantidades ni costos', async () => {
    const lista = (await llamar('GET', bodeguero, `/compras/ordenes?q=${s}`)).json();
    expect(lista.ciega).toBe(true);
    const fila = lista.elementos.find((o: { id: string }) => o.id === ocId);
    expect(fila).toBeDefined();
    expect(fila).not.toHaveProperty('total');
    expect(fila).not.toHaveProperty('avancePct');
    const d = (await llamar('GET', bodeguero, `/compras/ordenes/${ocId}`)).json();
    expect(d.ciega).toBe(true);
    expect(d).not.toHaveProperty('total');
    expect(d.lineasDetalle[0]).toEqual({ id: expect.any(String), producto: expect.objectContaining({ sku: expect.any(String) }), presentacion: expect.objectContaining({ codigo: expect.any(String) }) });
    expect((await llamar('GET', bodeguero, `/compras/ordenes?estado=BORRADOR&q=${s}`)).json().elementos).toEqual([]);

    const paraContador = (await llamar('GET', contador, `/compras/ordenes?estado=PENDIENTES&q=${s}`)).json();
    expect(paraContador).toMatchObject({ ciega: false, elementos: [{ id: ocId, total: '3605700', avancePct: '0' }] });
    expect((await llamar('GET', cajero, '/compras/ordenes')).statusCode).toBe(403);
  });

  it('anula o cierra con motivo y protege al proveedor con órdenes abiertas', async () => {
    const { tipoIdentificacion: _t, ...edicion } = { tipoIdentificacion: 'NIT', razonSocial: `Distribuidora Eléctrica ${s} S.A.S.`, plazoDias: 30, tiempoEntregaDias: 5, descuentoPactadoPct: '5' };
    const inactivar = await llamar('PUT', gerenteA, `/compras/proveedores/${proveedorId}`, { ...edicion, estado: 'INACTIVO' });
    expect(inactivar.json().mensaje).toContain('1 orden de compra por recibir');

    expect((await llamar('POST', gerenteA, `/compras/ordenes/${ocId}/cerrar`, { motivo: 'corto' })).statusCode).toBe(400);
    expect((await llamar('POST', gerenteA, `/compras/ordenes/${ocId}/cerrar`, { motivo: 'El proveedor no despachará el saldo' })).statusCode).toBe(204);
    const cerrada = (await llamar('GET', gerenteA, `/compras/ordenes/${ocId}`)).json();
    expect(cerrada).toMatchObject({ estado: 'CERRADA', observaciones: 'Entregar en muelle 2\nSaldo cerrado: El proveedor no despachará el saldo' });
    expect((await llamar('POST', gerenteA, `/compras/ordenes/${ocId}/anular`, { motivo: 'Ya no se necesita la mercancía' })).json().codigo).toBe('TRANSICION_INVALIDA');

    const otra = (await llamar('POST', gerenteB, '/compras/ordenes', nuevaOc())).json();
    expect((await llamar('POST', gerenteA, `/compras/ordenes/${otra.id}/aprobar`)).statusCode).toBe(204);
    expect((await llamar('POST', bodeguero, `/compras/ordenes/${otra.id}/anular`, { motivo: 'Ya no se necesita la mercancía' })).statusCode).toBe(403);
    expect((await llamar('POST', gerenteB, `/compras/ordenes/${otra.id}/anular`, { motivo: 'Ya no se necesita la mercancía' })).statusCode).toBe(204);
    expect((await llamar('PUT', gerenteA, `/compras/proveedores/${proveedorId}`, { ...edicion, estado: 'INACTIVO' })).statusCode).toBe(204);
    expect((await llamar('POST', gerenteA, '/compras/ordenes', nuevaOc())).json().mensaje).toBe('El proveedor está inactivo');
    expect(await prisma.eventoAuditoria.count({ where: { entidad: 'orden_compra', entidad_id: { in: [ocId, otra.id] } } })).toBe(7);
  });
});