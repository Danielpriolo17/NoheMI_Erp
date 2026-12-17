/**
 * E2E · RF-08 · CB-07 barrera 1 · Recepción ciega contra la OC sobre PostgreSQL y Redis reales:
 * acta de discrepancias, aprobación por otro usuario, prorrateo de flete y seguro, CPP,
 * alerta de margen, series y causación automática en Cuentas por Pagar.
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

type Cookies = Record<string, string>;
let app: NestFastifyApplication;
let prisma: PrismaClient;
let gerenteA: Cookies;
let gerenteB: Cookies;
let bodeguero: Cookies;
let contador: Cookies;
let cajero: Cookies;
let almacenId: string;
let proveedorId: string;
let oc1: string;
let rc1: string;
let listaId: string;
const ids: Record<string, string> = {};
const pres: Record<string, string> = {};

async function sesion(rol: string): Promise<Cookies> {
  const username = `rc_${randomUUID().slice(0, 8)}`;
  const r = await prisma.rol.findUniqueOrThrow({ where: { codigo: rol } });
  await prisma.usuario.create({
    data: { username, nombre_completo: `Prueba ${rol}`, password_hash: await new Argon2Hasher().generar(CLAVE), debe_cambiar_clave: false, usuario_rol_usuario: { create: { rol_id: r.id } } },
  });
  const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', headers: ORIGEN, payload: { username, password: CLAVE } });
  return { nh_sesion: login.cookies.find((c) => c.name === 'nh_sesion')?.value ?? '' };
}

const llamar = (metodo: 'GET' | 'POST' | 'PUT', cookies: Cookies, url: string, payload?: object) =>
  app.inject({ method: metodo, url: `/api/v1${url}`, headers: ORIGEN, cookies, ...(payload ? { payload } : {}) });

/** OC elaborada por el gerente A y aprobada por el B. */
async function ordenAprobada(lineas: object[]) {
  const r = await llamar('POST', gerenteA, '/compras/ordenes', { proveedorId, bodegaId: almacenId, lineas });
  expect(r.statusCode).toBe(201);
  expect((await llamar('POST', gerenteB, `/compras/ordenes/${r.json().id}/aprobar`)).statusCode).toBe(204);
  return r.json().id as string;
}
const recibir = (ordenCompraId: string, lineas: object[], extra: object = {}) =>
  llamar('POST', bodeguero, '/compras/recepciones', { ordenCompraId, facturaNumero: `F${s}-${randomInt(1e6)}`, lineas, ...extra });
const saldo = async (clave: string) => (await prisma.inventarioSaldo.findUnique({ where: { producto_id_bodega_id: { producto_id: ids[clave] as string, bodega_id: almacenId } } }))?.disponible.toString() ?? '0';

beforeAll(async () => {
  const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = modulo.createNestApplication<NestFastifyApplication>(new FastifyAdapter({ genReqId: () => randomUUID() }));
  await configurarApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  prisma = crearPrismaClient({ connectionString: process.env.DATABASE_URL as string });
  [gerenteA, gerenteB, bodeguero, contador, cajero] = [await sesion('ADMIN'), await sesion('ADMIN'), await sesion('BODEGUERO'), await sesion('CONTADOR'), await sesion('CAJERO')];
  almacenId = (await prisma.bodega.findFirstOrThrow({ where: { permite_recepcion: true, es_virtual: false, estado: 'ACTIVO' }, orderBy: { codigo: 'asc' } })).id;

  const m = (await llamar('GET', gerenteA, '/catalogo/maestros')).json() as { unidades: { id: string; codigo: string }[]; impuestos: { id: string; codigo: string }[] };
  const U = Object.fromEntries(m.unidades.map((u) => [u.codigo, u.id])) as Record<string, string>;
  const iva = m.impuestos.find((i) => i.codigo === 'IVA19')?.id;
  const categoria = (await llamar('POST', gerenteA, '/catalogo/categorias', { codigo: `R${s}`, nombre: `Recepción ${s}`, margenMinimoPct: '20' })).json().id;
  const crear = async (clave: string, unidad: string, compra: { unidad: string; factor: string } | null, extra: object = {}) => {
    const r = await llamar('POST', gerenteA, '/catalogo/productos', {
      sku: `${clave}-${s}`,
      nombre: `${clave} recepción ${s}`,
      categoriaId: categoria,
      unidadBaseId: U[unidad],
      impuestoId: iva,
      presentaciones: [
        { unidadId: U[unidad], factor: '1', esCompra: !compra, esVenta: true, predeterminadaVenta: true, codigos: [] },
        ...(compra ? [{ unidadId: U[compra.unidad], factor: compra.factor, esCompra: true, esVenta: false, predeterminadaVenta: false, codigos: [] }] : []),
      ],
      ...extra,
    });
    expect(r.statusCode).toBe(201);
    ids[clave] = r.json().id;
    for (const p of (await llamar('GET', gerenteA, `/catalogo/productos/${r.json().id}`)).json().presentaciones) pres[`${clave}:${p.unidad.codigo}`] = p.id;
  };
  await crear('CAB', 'M', { unidad: 'ROLLO', factor: '100' });
  await crear('TOR', 'UND', { unidad: 'CAJA', factor: '500' });
  await crear('TAL', 'UND', null, { controlaSerie: true, garantiaDias: 365 });
  await crear('BRO', 'UND', null);

  // Precio de venta vigente del cable: $2.600 por metro
  listaId = (await prisma.listaPrecio.create({ data: { codigo: `L${s}`, nombre: `Lista ${s}`, segmento: 'MOSTRADOR' } })).id;
  await prisma.listaPrecioItem.create({ data: { lista_precio_id: listaId, producto_unidad_id: pres['CAB:M'] as string, precio: '2600' } });

  const nit = String(randomInt(800_000_000, 999_999_999));
  const p = await llamar('POST', gerenteA, '/compras/proveedores', {
    tipoIdentificacion: 'NIT',
    numeroIdentificacion: `${nit}-${digitoVerificacion(nit)}`,
    razonSocial: `Ferrosur ${s} S.A.S.`,
    plazoDias: 30,
    tiempoEntregaDias: 3,
    prontoPagoPct: '2',
    prontoPagoDias: 10,
  });
  proveedorId = p.json().id;
  oc1 = await ordenAprobada([
    { productoId: ids.CAB, presentacionId: pres['CAB:ROLLO'], cantidad: '12', costoUnitario: '250000', descuentoPct: '5' },
    { productoId: ids.TOR, presentacionId: pres['TOR:CAJA'], cantidad: '2', costoUnitario: '60000' },
    { productoId: ids.TAL, presentacionId: pres['TAL:UND'], cantidad: '2', costoUnitario: '350000' },
  ]);
});

afterAll(async () => {
  // Deja la base de desarrollo limpia: sin existencias, CxP ni listas de estas pruebas
  const saldos = await prisma.inventarioSaldo.findMany({ where: { producto_id: { in: Object.values(ids) }, disponible: { gt: 0 } } });
  for (const x of saldos) {
    const series = await prisma.serie.findMany({ where: { producto_id: x.producto_id, bodega_id: x.bodega_id, estado: 'EN_STOCK' }, select: { numero: true } });
    const r = await llamar('POST', bodeguero, '/inventario/ajustes', {
      bodegaId: x.bodega_id,
      motivo: 'ERROR_DIGITACION',
      justificacion: 'Limpieza de la prueba automatizada de recepción',
      lineas: [{ productoId: x.producto_id, sentido: 'SALIDA', cantidad: x.disponible.toString(), series: series.map((y) => y.numero) }],
    });
    await llamar('POST', gerenteA, `/inventario/ajustes/${r.json().id}/aprobar`, { costos: [] });
  }
  await prisma.facturaProveedor.updateMany({ where: { proveedor_id: proveedorId }, data: { estado: 'ANULADA' } });
  await prisma.ordenCompra.updateMany({ where: { proveedor_id: proveedorId, estado: { in: ['APROBADA', 'RECIBIDA_PARCIAL'] } }, data: { estado: 'CERRADA' } });
  await prisma.proveedor.updateMany({ where: { id: proveedorId }, data: { estado: 'INACTIVO' } });
  await prisma.listaPrecio.updateMany({ where: { id: listaId }, data: { estado: 'INACTIVO' } });
  await prisma.producto.updateMany({ where: { id: { in: Object.values(ids) } }, data: { estado: 'INACTIVO' } });
  await app.close();
  await prisma.$disconnect();
});

describe('Recepción ciega con acta de discrepancias (RF-08, CB-07)', () => {
  it('solo el bodeguero recibe, y el conteo se valida antes de comparar', async () => {
    const linea = { productoId: ids.CAB, contadaBase: '1200' };
    expect((await llamar('POST', gerenteA, '/compras/recepciones', { ordenCompraId: oc1, facturaNumero: 'X1', lineas: [linea] })).statusCode).toBe(403);
    expect((await recibir(oc1, [linea], { facturaNumero: '' })).json().campos[0].ruta).toBe('facturaNumero');
    expect((await recibir(oc1, [{ productoId: ids.CAB, contadaBase: '0' }])).json().mensaje).toBe('No se contó ninguna unidad');
    expect((await recibir(oc1, [{ productoId: ids.TOR, contadaBase: '10.5' }])).json().codigo).toBe('DECIMALES_NO_PERMITIDOS');
    const series = await recibir(oc1, [{ productoId: ids.TAL, contadaBase: '2', series: ['A1'] }]);
    expect(series.json().mensaje).toContain('registre 2 número(s) de serie');
  });

  it('con diferencias o fletes queda en revisión sin revelarle lo pedido al bodeguero', async () => {
    const r = await recibir(
      oc1,
      [
        { productoId: ids.CAB, contadaBase: '1100' },
        { productoId: ids.TOR, contadaBase: '1050', averiadaBase: '30', observacion: 'Caja mojada' },
        { productoId: ids.TAL, contadaBase: '2', series: [`TL${s}-1`, `tl${s}-2`] },
        { productoId: ids.BRO, contadaBase: '5' },
      ],
      { facturaNumero: `fe-${s}`, remisionProveedor: 'REM-77', valorFlete: '80000', valorSeguro: '7700' },
    );
    expect(r.statusCode).toBe(201);
    expect(r.json()).toEqual({ id: expect.any(String), numero: expect.stringMatching(/^RC-\d{6}$/), estado: 'PENDIENTE_APROBACION', revision: ['DIFERENCIAS', 'GASTOS'] });
    rc1 = r.json().id;
    expect(await saldo('CAB')).toBe('0');

    const ciega = (await llamar('GET', bodeguero, `/compras/recepciones/${rc1}`)).json();
    expect(ciega).toMatchObject({ ciega: true, estado: 'PENDIENTE_APROBACION', facturaNumero: `FE-${s}` });
    expect(ciega).not.toHaveProperty('acta');
    expect(ciega).not.toHaveProperty('valorFlete');
    expect(ciega.lineasDetalle.find((l: { producto: { sku: string } }) => l.producto.sku === `TAL-${s}`)).toEqual(
      expect.objectContaining({ contadaBase: '2', series: [`TL${s}-1`, `TL${s}-2`] }),
    );
    expect(ciega.lineasDetalle[0]).not.toHaveProperty('esperadaBase');
    expect((await recibir(oc1, [{ productoId: ids.CAB, contadaBase: '100' }])).json().mensaje).toContain('pendiente de aprobación');
    expect((await llamar('POST', bodeguero, `/compras/recepciones/${rc1}/aprobar`, {})).statusCode).toBe(403);

    const acta = (await llamar('GET', contador, `/compras/recepciones/${rc1}`)).json().acta;
    expect(acta.map((a: { tipo: string; producto: { sku: string }; cantidadBase: string }) => `${a.tipo}:${a.producto.sku.split('-')[0]}:${a.cantidadBase}`).sort()).toEqual(
      ['AVERIA:TOR:30', 'FALTANTE:CAB:100', 'SOBRANTE:BRO:5', 'SOBRANTE:TOR:50'].sort(),
    );
    expect(acta.filter((a: { observacion: string | null }) => a.observacion).map((a: { tipo: string; observacion: string }) => `${a.tipo}:${a.observacion}`)).toEqual(['AVERIA:Caja mojada']);
  });

  it('otro gerente aprueba: entra lo aceptado al costo con flete y se causa la CxP', async () => {
    const d = (await llamar('GET', gerenteA, `/compras/recepciones/${rc1}`)).json();
    const linea = (sku: string) => d.lineasDetalle.find((l: { producto: { sku: string } }) => l.producto.sku === `${sku}-${s}`);
    expect(linea('CAB')).toMatchObject({ esperadaBase: '1200', contadaBase: '1100', costoOcBase: '2375' });
    expect(linea('TOR')).toMatchObject({ esperadaBase: '1000', contadaBase: '1050', aceptadaBase: '1020' });
    const decisiones = [
      { lineaId: linea('TOR').id, aceptar: true },
      { lineaId: linea('BRO').id, aceptar: true },
    ];
    expect((await llamar('POST', gerenteA, `/compras/recepciones/${rc1}/aprobar`, { decisiones })).json().mensaje).toContain('indique su costo');
    decisiones[1] = { lineaId: linea('BRO').id, aceptar: false };
    expect((await llamar('POST', gerenteA, `/compras/recepciones/${rc1}/aprobar`, { decisiones, observacion: 'Broca devuelta al transportador' })).statusCode).toBe(204);
    expect((await llamar('POST', gerenteB, `/compras/recepciones/${rc1}/aprobar`, { decisiones })).json().codigo).toBe('TRANSICION_INVALIDA');

    const a = (await llamar('GET', contador, `/compras/recepciones/${rc1}`)).json();
    expect(a).toMatchObject({ estado: 'APROBADA', aprobadaPor: 'Prueba ADMIN', observacion: 'Broca devuelta al transportador', total: '4175231' });
    // Mercancía 3.434.900 + gastos 87.700 + IVA 652.631; vence a 30 días con 2 % a 10 días
    expect(a.cuentaPorPagar).toMatchObject({ numero: `FE-${s}`, subtotal: '3522600', impuestos: '652631', retenciones: '0', total: '4175231', saldo: '4175231', prontoPagoPct: '2', estado: 'PENDIENTE' });
    const dias = (x: string) => (new Date(`${x}T00:00:00Z`).getTime() - new Date(`${a.cuentaPorPagar.fechaEmision}T00:00:00Z`).getTime()) / 86_400_000;
    expect([dias(a.cuentaPorPagar.fechaVencimiento), dias(a.cuentaPorPagar.prontoPagoHasta)]).toEqual([30, 10]);
    expect(a.acta.map((x: { tipo: string; producto: { sku: string }; estado: string }) => `${x.tipo}:${x.producto.sku.split('-')[0]}:${x.estado}`).sort()).toEqual(
      ['AVERIA:TOR:APROBADO', 'FALTANTE:CAB:APROBADO', 'SOBRANTE:BRO:RECHAZADO', 'SOBRANTE:TOR:APROBADO'].sort(),
    );

    // Flete y seguro repartidos por valor: la entrada valorizada suma mercancía + gastos (al centavo)
    const valorizado = a.lineasDetalle
      .filter((l: { costoEntradaBase: string | null }) => l.costoEntradaBase)
      .reduce((t: number, l: { aceptadaBase: string; costoEntradaBase: string }) => t + Number(l.aceptadaBase) * Number(l.costoEntradaBase), 0);
    expect(Math.abs(valorizado - 3_522_600)).toBeLessThan(0.01);
    expect([await saldo('CAB'), await saldo('TOR'), await saldo('TAL'), await saldo('BRO')]).toEqual(['1100', '1020', '2', '0']);

    // CPP y alerta de margen: el cable a $2.600 ya no cubre el 20 % sobre su nuevo costo
    const cab = a.costos.find((c: { producto: { sku: string } }) => c.producto.sku === `CAB-${s}`);
    expect(cab).toMatchObject({ cppAnterior: '0', margenMinimoPct: '20', precioVigente: '2600', erosiona: true });
    expect(Number(cab.cppNuevo)).toBeCloseTo(2375 * (1 + 87_700 / 3_434_900), 4);
    expect((await prisma.producto.findUniqueOrThrow({ where: { id: ids.CAB } })).costo_ultimo.toString()).toBe(cab.costoEntrada);
    expect((await prisma.proveedorProducto.findUniqueOrThrow({ where: { proveedor_id_producto_id: { proveedor_id: proveedorId, producto_id: ids.CAB as string } } })).ultimo_costo.toString()).toBe('2375');

    // Series en stock con su trazabilidad
    const serie = await prisma.serie.findUniqueOrThrow({ where: { producto_id_numero: { producto_id: ids.TAL as string, numero: `TL${s}-1` } }, include: { movimientos: true } });
    expect(serie).toMatchObject({ estado: 'EN_STOCK', bodega_id: almacenId });
    expect(serie.movimientos[0]).toMatchObject({ documento_tipo: 'RECEPCION', documento_numero: a.numero });

    // La OC avanza y queda esperando el cable faltante
    const oc = (await llamar('GET', gerenteA, `/compras/ordenes/${oc1}`)).json();
    expect(oc).toMatchObject({ estado: 'RECIBIDA_PARCIAL', recepciones: [{ id: rc1, estado: 'APROBADA' }] });
    expect(oc.lineasDetalle.map((l: { producto: { sku: string }; cantidadRecibidaBase: string }) => `${l.producto.sku.split('-')[0]}:${l.cantidadRecibidaBase}`).sort()).toEqual(['CAB:1100', 'TAL:2', 'TOR:1020']);

    // La base congela lo contado
    await expect(prisma.recepcionLinea.updateMany({ where: { recepcion_id: rc1 }, data: { cantidad_contada_base: 1 } })).rejects.toThrow(/inalterables/);
    await expect(prisma.recepcion.update({ where: { id: rc1 }, data: { valor_flete: 1 } })).rejects.toThrow(/inalterable/);
  });

  it('sin diferencias ni gastos entra directo al inventario y completa la OC', async () => {
    const r = await recibir(oc1, [{ productoId: ids.CAB, contadaBase: '100' }]);
    expect(r.json()).toMatchObject({ estado: 'APROBADA', revision: [] });
    expect(await saldo('CAB')).toBe('1200');
    const d = (await llamar('GET', gerenteB, `/compras/recepciones/${r.json().id}`)).json();
    expect(d).toMatchObject({ aprobadaPor: null, acta: [], cuentaPorPagar: { subtotal: '237500', impuestos: '45125', total: '282625' } });
    expect((await llamar('GET', gerenteA, `/compras/ordenes/${oc1}`)).json().estado).toBe('RECIBIDA');
    expect((await recibir(oc1, [{ productoId: ids.CAB, contadaBase: '1' }])).json().mensaje).toContain('no tiene mercancía por recibir');
  });

  it('el gerente puede rechazar el conteo; la factura no se repite', async () => {
    const oc2 = await ordenAprobada([{ productoId: ids.TOR, presentacionId: pres['TOR:CAJA'], cantidad: '1', costoUnitario: '60000' }]);
    expect((await recibir(oc2, [{ productoId: ids.TOR, contadaBase: '500' }], { facturaNumero: `FE-${s}` })).json().codigo).toBe('DUPLICADO');
    const r = await recibir(oc2, [{ productoId: ids.TOR, contadaBase: '400' }]);
    expect(r.json().estado).toBe('PENDIENTE_APROBACION');
    expect((await llamar('POST', contador, `/compras/recepciones/${r.json().id}/rechazar`, { motivo: 'Recontar la estiba completa' })).statusCode).toBe(403);
    expect((await llamar('POST', gerenteB, `/compras/recepciones/${r.json().id}/rechazar`, { motivo: 'Recontar la estiba completa' })).statusCode).toBe(204);
    const rechazada = (await llamar('GET', gerenteA, `/compras/recepciones/${r.json().id}`)).json();
    expect(rechazada).toMatchObject({ estado: 'RECHAZADA', observacion: 'Rechazada: Recontar la estiba completa', cuentaPorPagar: null, acta: [{ tipo: 'FALTANTE', estado: 'RECHAZADO' }] });
    expect(await saldo('TOR')).toBe('1020');

    const recuento = await recibir(oc2, [{ productoId: ids.TOR, contadaBase: '500' }]);
    expect(recuento.json().estado).toBe('APROBADA');
    expect(await saldo('TOR')).toBe('1520');
  });

  it('lista ciega para la bodega y valorizada para contabilidad', async () => {
    const paraBodega = (await llamar('GET', bodeguero, `/compras/recepciones?q=Ferrosur ${s}`)).json();
    expect(paraBodega.ciega).toBe(true);
    expect(paraBodega.elementos.length).toBeGreaterThanOrEqual(4);
    expect(paraBodega.elementos[0]).not.toHaveProperty('total');
    expect(paraBodega.elementos[0]).not.toHaveProperty('discrepancias');
    const paraContador = (await llamar('GET', contador, `/compras/recepciones?estado=APROBADA&q=Ferrosur ${s}`)).json();
    expect(paraContador.elementos.find((x: { id: string }) => x.id === rc1)).toMatchObject({ discrepancias: 4, total: '4175231' });
    expect((await llamar('GET', cajero, '/compras/recepciones')).statusCode).toBe(403);
    expect(await prisma.eventoAuditoria.count({ where: { entidad: 'recepcion', entidad_id: rc1 } })).toBe(2);
  });
});