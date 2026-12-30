/**
 * E2E · RF-14 cobro en el POS y RF-18 pagos mixtos sobre PostgreSQL y Redis reales: sin turno no
 * se cobra; la venta directa y el ticket de preventa se facturan con número sin saltos, descargan
 * el inventario a custodia en la misma transacción y generan alistamiento; los pagos cuadran al
 * peso con vueltos; el crédito va a cartera con factura electrónica; las referencias bancarias son
 * únicas; dos cajas no venden la misma última unidad (CB-04); reintentar no factura dos veces
 * (CB-01) y tesorería confirma las transferencias.
 */
import { randomUUID } from 'node:crypto';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { contextoAperturaTurno, contextoDescuentosVenta, contextoLiberarCupo } from '@nohemi/contracts';
import { crearPrismaClient, type PrismaClient } from '@nohemi/db';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/app.setup';
import { Argon2Hasher } from '../src/modulos/identidad/infraestructura/argon2.hasher';

const ORIGEN = { origin: 'http://localhost:3000' };
const CLAVE = 'ClaveDePrueba#2026';
const s = randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();

type Cookies = Record<string, string>;
interface Usuario {
  id: string;
  username: string;
  cookies: Cookies;
}
let app: NestFastifyApplication;
let prisma: PrismaClient;
let gerente: Usuario;
let cajero: Usuario;
let cajero2: Usuario;
let vendedor: Usuario;
let otroVendedor: Usuario;
let sucursalId: string;
let mostradorId: string;
let patioId: string;
let terminalId: string;
let terminal2Id: string;
let categoriaId: string;
let clienteId: string;
let obraId: string;
const p: Record<'tornillo' | 'cemento' | 'kit' | 'escaso', { id: string; presentacionId: string }> = {} as never;

async function entrar(username: string, terminal?: string): Promise<Cookies> {
  const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', headers: ORIGEN, payload: { username, password: CLAVE, ...(terminal ? { terminal } : {}) } });
  const c = login.cookies.find((x) => x.name === 'nh_sesion');
  if (!c) throw new Error(`Login fallido de ${username}: ${login.body}`);
  return { nh_sesion: c.value };
}

async function usuario(rol: string, esSupervisor = false, terminal?: string): Promise<Usuario> {
  const username = `pos_${randomUUID().slice(0, 8)}`;
  const r = await prisma.rol.findUniqueOrThrow({ where: { codigo: rol } });
  const u = await prisma.usuario.create({
    data: {
      username,
      nombre_completo: `Prueba ${rol}`,
      password_hash: await new Argon2Hasher().generar(CLAVE),
      es_supervisor: esSupervisor,
      debe_cambiar_clave: false,
      usuario_rol_usuario: { create: { rol_id: r.id } },
    },
  });
  return { id: u.id, username, cookies: await entrar(username, terminal) };
}

const llamar = (metodo: 'GET' | 'POST' | 'PUT', u: Usuario, url: string, payload?: object) =>
  app.inject({ method: metodo, url: `/api/v1${url}`, headers: ORIGEN, cookies: u.cookies, ...(payload ? { payload } : {}) });

const autorizar = async (u: Usuario, accion: string, contexto: object, recurso?: { tipo: string; id: string }) => {
  const r = await llamar('POST', u, '/autorizaciones', {
    accion, contexto, motivo: 'Prueba automática', supervisor: gerente.username, metodo: 'CLAVE', credencial: CLAVE,
    ...(recurso ? { recursoTipo: recurso.tipo, recursoId: recurso.id } : {}),
  });
  expect(r.statusCode).toBe(201);
  return r.json().id as string;
};

const linea = (k: keyof typeof p, cantidad: string, extra: object = {}) => ({ productoUnidadId: p[k].presentacionId, cantidad, ...extra });
const efectivo = (valor: string, recibido = valor) => ({ medio: 'EFECTIVO', valor, recibido });
const cobrar = (u: Usuario, datos: object) =>
  llamar('POST', u, '/caja/cobros', { operacionId: randomUUID(), tipoDocumento: 'POS', modalidad: 'INMEDIATA', ...datos });

const saldo = async (k: keyof typeof p, bodega = mostradorId) => {
  const x = await prisma.inventarioSaldo.findUniqueOrThrow({ where: { producto_id_bodega_id: { producto_id: p[k].id, bodega_id: bodega } } });
  return { fisico: x.fisico.toString(), disponible: x.disponible.toString(), custodia: x.custodia.toString() };
};

beforeAll(async () => {
  const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = modulo.createNestApplication<NestFastifyApplication>(new FastifyAdapter({ genReqId: () => randomUUID() }));
  await configurarApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  prisma = crearPrismaClient({ connectionString: process.env.DATABASE_URL as string });

  sucursalId = (await prisma.sucursal.create({ data: { codigo: `P${s}`, nombre: `Sede POS ${s}` } })).id;
  mostradorId = (await prisma.bodega.create({ data: { sucursal_id: sucursalId, codigo: `P${s}-M`, nombre: 'Mostrador POS', tipo: 'MOSTRADOR', permite_facturacion: true } })).id;
  patioId = (await prisma.bodega.create({ data: { sucursal_id: sucursalId, codigo: `P${s}-P`, nombre: 'Patio POS', tipo: 'PATIO_GRANEL', permite_facturacion: true, permite_despacho: true } })).id;
  terminalId = (await prisma.terminal.create({ data: { codigo: `PA-${s}`, nombre: 'POS e2e', tipo: 'POS', sucursal_id: sucursalId, bodega_descarga_id: mostradorId } })).id;
  terminal2Id = (await prisma.terminal.create({ data: { codigo: `PB-${s}`, nombre: 'POS e2e 2', tipo: 'POS', sucursal_id: sucursalId, bodega_descarga_id: mostradorId } })).id;
  for (const [t, tipo, prefijo] of [
    [terminalId, 'TIRILLA_POS', `P${s}`],
    [terminalId, 'FACTURA_ELECTRONICA', `F${s}`],
    [terminal2Id, 'TIRILLA_POS', `Q${s}`],
  ] as const) {
    await prisma.consecutivo.create({ data: { tipo_documento: tipo, prefijo, terminal_id: t, rango_desde: 1, rango_hasta: 5000, siguiente: 1 } });
  }

  gerente = await usuario('ADMIN', true);
  cajero = await usuario('CAJERO', false, `PA-${s}`);
  cajero2 = await usuario('CAJERO', false, `PB-${s}`);
  vendedor = await usuario('VENDEDOR');
  otroVendedor = await usuario('VENDEDOR');

  const m = (await llamar('GET', gerente, '/catalogo/maestros')).json() as { unidades: { id: string; codigo: string }[]; impuestos: { id: string; codigo: string }[] };
  const und = m.unidades.find((u) => u.codigo === 'UND')?.id;
  const iva = m.impuestos.find((i) => i.codigo === 'IVA19')?.id;
  categoriaId = (await llamar('POST', gerente, '/catalogo/categorias', { codigo: `P${s}`, nombre: `POS ${s}`, margenMinimoPct: '10' })).json().id;
  const mostrador = (await prisma.listaPrecio.findFirstOrThrow({ where: { es_predeterminada: true } })).id;
  const crear = async (k: keyof typeof p, precio: string, cpp: number, stock: number, componentes?: { productoId: string; cantidad: string }[]) => {
    const r = await llamar('POST', gerente, '/catalogo/productos', {
      sku: `POS-${s}-${k.toUpperCase()}`,
      nombre: `Producto ${k} ${s}`,
      categoriaId,
      unidadBaseId: und,
      impuestoId: iva,
      ...(componentes ? { esKit: true, componentes } : {}),
      presentaciones: [{ unidadId: und, factor: '1', esCompra: !componentes, esVenta: true, predeterminadaVenta: true, codigos: [] }],
    });
    expect(r.statusCode).toBe(201);
    const presentacionId = (await prisma.productoUnidad.findFirstOrThrow({ where: { producto_id: r.json().id } })).id;
    p[k] = { id: r.json().id, presentacionId };
    expect((await llamar('PUT', gerente, `/ventas/listas/${mostrador}/precios`, { cambios: [{ productoUnidadId: presentacionId, precio }] })).statusCode).toBe(200);
    if (!componentes) {
      await prisma.producto.update({ where: { id: r.json().id }, data: { cpp } });
      await prisma.inventarioSaldo.create({ data: { producto_id: r.json().id, bodega_id: mostradorId, fisico: stock, disponible: stock } });
      await prisma.inventarioSaldo.create({ data: { producto_id: r.json().id, bodega_id: patioId, fisico: stock, disponible: stock } });
    }
  };
  // Precios sin IVA: $10.000 → $11.900 con IVA; $25.210,084034 → $30.000
  await crear('tornillo', '10000', 6000, 100);
  await crear('cemento', '25210.084034', 18000, 50);
  await crear('escaso', '8403.361345', 5000, 1);
  await crear('kit', '42016.806723', 0, 0, [
    { productoId: p.tornillo.id, cantidad: '2' },
    { productoId: p.cemento.id, cantidad: '1' },
  ]);

  const nit = `9${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  clienteId = (await llamar('POST', gerente, '/ventas/clientes', { tipoIdentificacion: 'NIT', numeroIdentificacion: nit, razonSocial: `Constructora POS ${s}` })).json().id;
  await prisma.cliente.update({ where: { id: clienteId }, data: { cupo_credito: 100000, plazo_dias: 30 } });
  const obra = await llamar('POST', gerente, `/ventas/clientes/${clienteId}/obras`, { nombreObra: 'Torre norte', direccion: 'Calle 100 # 20-30', ciudad: 'Bogotá' });
  expect(obra.statusCode).toBe(201);
  obraId = obra.json().id;
});

afterAll(async () => {
  // Nada se borra: los pagos de prueba pendientes se resuelven para no quedar en la bandeja de tesorería
  await prisma.$executeRaw`
    UPDATE "pago" SET "estado_confirmacion" = 'RECHAZADO', "confirmado_por_id" = ${gerente.id}::uuid, "confirmado_en" = now(), "motivo_rechazo" = 'Pago de prueba automática'
    WHERE "estado_confirmacion" = 'PENDIENTE' AND "factura_id" IN (SELECT "id" FROM "factura" WHERE "sucursal_id" = ${sucursalId}::uuid)`;
  for (const k of Object.keys(p) as (keyof typeof p)[]) {
    await prisma.inventarioSaldo.updateMany({ where: { producto_id: p[k].id }, data: { fisico: 0, disponible: 0, reservado: 0, custodia: 0 } }).catch(() => undefined);
  }
  await prisma.producto.updateMany({ where: { id: { in: Object.values(p).map((x) => x.id) } }, data: { estado: 'INACTIVO' } });
  await prisma.categoria.updateMany({ where: { id: categoriaId }, data: { estado: 'INACTIVO' } });
  await prisma.cliente.updateMany({ where: { id: clienteId }, data: { estado: 'INACTIVO' } });
  await prisma.consecutivo.updateMany({ where: { terminal_id: { in: [terminalId, terminal2Id] } }, data: { estado: 'INACTIVO' } });
  await prisma.terminal.updateMany({ where: { sucursal_id: sucursalId }, data: { estado: 'INACTIVO' } });
  await prisma.bodega.updateMany({ where: { sucursal_id: sucursalId }, data: { estado: 'INACTIVO' } });
  await prisma.sucursal.updateMany({ where: { id: sucursalId }, data: { estado: 'INACTIVO' } });
  await app.close();
  await prisma.$disconnect();
});

describe('Cobro en el POS (RF-14, RF-18)', () => {
  it('sin turno abierto la caja no cobra', async () => {
    const r = await llamar('POST', cajero, '/caja/cobros/previsualizacion', { lineas: [linea('tornillo', '1')] });
    expect(r.statusCode).toBe(409);
    expect(r.json().mensaje).toMatch(/Abra su turno/);
    for (const [u, t] of [
      [cajero, terminalId],
      [cajero2, terminal2Id],
    ] as const) {
      const a = await autorizar(u, 'caja:entregar_base', contextoAperturaTurno(t, '100000'), { tipo: 'terminal', id: t });
      expect((await llamar('POST', u, '/caja/turno', { baseInicial: '100000', aprobacionId: a })).statusCode).toBe(201);
    }
  });

  it('venta directa a consumidor final: efectivo con vueltos, custodia y alistamiento', async () => {
    const v = (await llamar('POST', cajero, '/caja/cobros/previsualizacion', { lineas: [linea('tornillo', '2'), linea('cemento', '1')] })).json();
    expect(v).toMatchObject({ cliente: { consumidorFinal: true, identificacion: '222222222222' }, total: '53800.00', documentoSugerido: 'POS', faltantes: [], requiereAutorizacionDescuento: false });
    expect(v.lineas[0]).toMatchObject({ precioUnitarioConIva: '11900.00', disponibleBase: '100', bodega: { id: mostradorId } });

    const operacionId = randomUUID();
    const r = await cobrar(cajero, { operacionId, lineas: [linea('tornillo', '2'), linea('cemento', '1')], pagos: [efectivo('53800', '60000')] });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ documento: `P${s}1`, tipo: 'POS', total: '53800.00', cambio: '6200.00', credito: '0.00', pendientesConfirmacion: 0, repetida: false });
    expect(r.json().alistamientos).toEqual([{ numero: expect.stringMatching(/^AL-\d{6}$/), bodega: 'Mostrador POS' }]);
    // Lo vendido sale del disponible y queda en custodia; el físico sale al despachar
    expect(await saldo('tornillo')).toEqual({ fisico: '100', disponible: '98', custodia: '2' });

    const f = await prisma.factura.findUniqueOrThrow({ where: { id: r.json().id }, include: { pagos: true, factura_lineas: true, cliente: { include: { tercero: true } } } });
    expect(f.cliente.tercero.numero_identificacion).toBe('222222222222');
    expect(f).toMatchObject({ estado_fiscal: 'PENDIENTE', modalidad_entrega: 'INMEDIATA', es_credito: false });
    expect(f.costo_total.toString()).toBe('30000');
    expect(f.pagos[0]).toMatchObject({ medio: 'EFECTIVO' });
    expect(f.pagos[0]?.cambio.toString()).toBe('6200');
    expect(await prisma.kardexMovimiento.count({ where: { documento_id: f.id, tipo: 'SALIDA_VENTA' } })).toBe(2);
    expect(await prisma.custodiaSaldo.count({ where: { factura_linea: { factura_id: f.id } } })).toBe(2);
    expect(await prisma.outboxEvento.count({ where: { agregado_id: f.id, tipo_evento: 'FacturaEmitida' } })).toBe(1);

    // Reintentar la misma operación (la red se cortó) devuelve la misma factura sin descontar otra vez
    const otra = await cobrar(cajero, { operacionId, lineas: [linea('tornillo', '2'), linea('cemento', '1')], pagos: [efectivo('53800', '60000')] });
    expect(otra.json()).toMatchObject({ id: r.json().id, documento: `P${s}1`, repetida: true, cambio: '6200.00' });
    expect(await saldo('tornillo')).toEqual({ fisico: '100', disponible: '98', custodia: '2' });

    const t = (await llamar('GET', cajero, `/caja/facturas/${f.id}`)).json();
    expect(t).toMatchObject({ documento: `P${s}1`, cliente: { consumidorFinal: true }, terminal: `PA-${s}`, cambio: '6200.00', ivaPorTarifa: [{ tarifa: '19', base: '45210.08', iva: '8589.92' }] });
    expect((await llamar('GET', otroVendedor, `/caja/facturas/${f.id}`)).statusCode).toBe(404);
  });

  it('los pagos deben cuadrar al peso; un error no consume número ni inventario', async () => {
    const falta = await cobrar(cajero, { lineas: [linea('tornillo', '1')], pagos: [efectivo('11000', '11000')] });
    expect(falta.statusCode).toBe(400);
    expect(falta.json().mensaje).toBe('Faltan $900.00 por pagar');
    const doble = await cobrar(cajero, { lineas: [linea('tornillo', '1')], pagos: [efectivo('5000'), efectivo('6900')] });
    expect(doble.statusCode).toBe(400);

    const ref = `R${s}1`;
    const ok = await cobrar(cajero, { lineas: [linea('tornillo', '1')], pagos: [{ medio: 'TRANSFERENCIA', valor: '11900', banco: 'Bancolombia', referencia: ref }] });
    expect(ok.json()).toMatchObject({ documento: `P${s}2`, pendientesConfirmacion: 1 });
    const repetida = await cobrar(cajero, { lineas: [linea('tornillo', '1')], pagos: [{ medio: 'TRANSFERENCIA', valor: '11900', banco: 'BANCOLOMBIA', referencia: `${ref.slice(0, 2)}-${ref.slice(2)}` }] });
    expect(repetida.statusCode).toBe(409);
    expect(repetida.json()).toMatchObject({ codigo: 'DUPLICADO' });
    expect(await saldo('tornillo')).toEqual({ fisico: '100', disponible: '97', custodia: '3' });
    // La siguiente factura conserva la numeración sin saltos
    const sig = await cobrar(cajero, { lineas: [linea('tornillo', '1')], pagos: [{ medio: 'TARJETA_DEBITO', valor: '11900', numeroAprobacion: '884512' }] });
    expect(sig.json().documento).toBe(`P${s}3`);
  });

  it('cobra el ticket de preventa con sus precios y el vendedor; se cobra una sola vez', async () => {
    const pv = await llamar('POST', vendedor, '/ventas/preventas', { sucursalId, lineas: [linea('cemento', '2', { descuentoManualPct: '5' })] });
    expect(pv.statusCode).toBe(201);
    const v = (await llamar('POST', cajero, '/caja/cobros/previsualizacion', { preventaId: pv.json().id })).json();
    expect(v).toMatchObject({ preventa: { codigoTicket: pv.json().codigoTicket, vendedor: 'Prueba VENDEDOR' }, total: '57000.00', lista: 'Precios del ticket' });
    expect((await llamar('POST', cajero, '/caja/cobros/previsualizacion', { preventaId: pv.json().id, lineas: [linea('tornillo', '1')] })).statusCode).toBe(400);

    const r = await cobrar(cajero, {
      preventaId: pv.json().id,
      pagos: [
        { medio: 'TARJETA_CREDITO', valor: '40000', numeroAprobacion: 'A77120' },
        efectivo('17000', '20000'),
      ],
    });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ total: '57000.00', cambio: '3000.00' });
    const f = await prisma.factura.findUniqueOrThrow({ where: { id: r.json().id } });
    expect(f.vendedor_id).toBe(vendedor.id);
    expect(f.preventa_id).toBe(pv.json().id);
    expect((await prisma.preventa.findUniqueOrThrow({ where: { id: pv.json().id } })).estado).toBe('COBRADA');
    const otra = await cobrar(cajero, { preventaId: pv.json().id, pagos: [efectivo('57000')] });
    expect(otra.statusCode).toBe(409);
  });

  it('crédito: factura electrónica, cartera con vencimiento y autorización si excede el cupo', async () => {
    const consumidor = await cobrar(cajero, { lineas: [linea('tornillo', '1')], pagos: [{ medio: 'CREDITO_INTERNO', valor: '11900' }] });
    expect(consumidor.json().mensaje).toMatch(/Identifique al cliente/);
    const pos = await cobrar(cajero, { clienteId, lineas: [linea('cemento', '2')], pagos: [{ medio: 'CREDITO_INTERNO', valor: '60000' }] });
    expect(pos.statusCode).toBe(400);
    expect(pos.json().mensaje).toMatch(/electrónicamente/);

    const v = (await llamar('POST', cajero, '/caja/cobros/previsualizacion', { clienteId, lineas: [linea('cemento', '2')] })).json();
    expect(v).toMatchObject({ documentoSugerido: 'ELECTRONICA', credito: { estado: 'DISPONIBLE', disponible: '100000.00' } });
    const r = await cobrar(cajero, { clienteId, tipoDocumento: 'ELECTRONICA', lineas: [linea('cemento', '2')], pagos: [{ medio: 'CREDITO_INTERNO', valor: '50000' }, efectivo('10000')] });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ documento: `F${s}1`, tipo: 'ELECTRONICA', credito: '50000.00' });
    const cxc = await prisma.cuentaPorCobrar.findUniqueOrThrow({ where: { factura_id: r.json().id }, include: { factura: true } });
    expect(cxc.saldo.toString()).toBe('50000');
    expect(cxc.factura.es_credito).toBe(true);
    const dias = (cxc.fecha_vencimiento.getTime() - cxc.factura.fecha_contable.getTime()) / 86_400_000;
    expect(dias).toBe(30);

    // Quedan $50.000 de cupo: $60.000 a crédito requieren liberar el cupo
    const mucho = { clienteId, tipoDocumento: 'ELECTRONICA', lineas: [linea('cemento', '2')], pagos: [{ medio: 'CREDITO_INTERNO', valor: '60000' }] };
    const sin = await cobrar(cajero, mucho);
    expect(sin.statusCode).toBe(428);
    expect(sin.json().detalle).toMatchObject({ accion: 'cliente:liberar_cupo' });
    const a = await autorizar(cajero, 'cliente:liberar_cupo', contextoLiberarCupo(clienteId, '60000'), { tipo: 'cliente', id: clienteId });
    const con = await cobrar(cajero, { ...mucho, aprobacionCreditoId: a });
    expect(con.statusCode).toBe(201);
    expect((await prisma.factura.findUniqueOrThrow({ where: { id: con.json().id } })).aprobacion_credito_id).toBe(a);
  });

  it('saldo a favor del cliente, descuento autorizado, entrega parcial y domicilio', async () => {
    const sf = await prisma.saldoFavor.create({ data: { cliente_id: clienteId, origen: 'ANTICIPO', valor_inicial: 20000, saldo: 20000 } });
    const v = (await llamar('POST', cajero, '/caja/cobros/previsualizacion', { clienteId, lineas: [linea('tornillo', '1')] })).json();
    expect(v.saldosFavor).toEqual([expect.objectContaining({ id: sf.id, saldo: '20000.00' })]);
    const usa = await cobrar(cajero, { clienteId, lineas: [linea('tornillo', '2')], pagos: [{ medio: 'SALDO_FAVOR', valor: '20000', saldoFavorId: sf.id }, efectivo('3800')] });
    expect(usa.statusCode).toBe(201);
    expect((await prisma.saldoFavor.findUniqueOrThrow({ where: { id: sf.id } })).saldo.toString()).toBe('0');
    expect((await cobrar(cajero, { clienteId, lineas: [linea('tornillo', '1')], pagos: [{ medio: 'SALDO_FAVOR', valor: '11900', saldoFavorId: sf.id }] })).statusCode).toBe(400);

    const desc = [linea('tornillo', '1', { descuentoManualPct: '15' })];
    expect((await cobrar(cajero, { lineas: desc, pagos: [efectivo('10115')] })).statusCode).toBe(428);
    const a = await autorizar(cajero, 'venta:descuento_extra', contextoDescuentosVenta(null, [{ productoUnidadId: p.tornillo.presentacionId, descuentoManualPct: '15' }]));
    expect((await cobrar(cajero, { lineas: desc, pagos: [efectivo('10115')], aprobacionDescuentoId: a })).statusCode).toBe(201);

    const antes = await saldo('cemento');
    const parcial = await cobrar(cajero, {
      clienteId,
      modalidad: 'PARCIAL',
      lineas: [linea('cemento', '4'), linea('tornillo', '3')],
      entregasAhora: [{ productoUnidadId: p.cemento.presentacionId, cantidad: '1' }],
      pagos: [efectivo('155700')],
    });
    expect(parcial.statusCode).toBe(201);
    const ordenes = await prisma.ordenAlistamiento.findMany({ where: { factura_id: parcial.json().id }, include: { orden_alistamiento_lineas: true } });
    expect(ordenes).toHaveLength(1);
    expect(ordenes[0]?.orden_alistamiento_lineas.map((l) => l.cantidad_base.toString())).toEqual(['1']);
    expect(await saldo('cemento')).toEqual({ fisico: antes.fisico, disponible: String(Number(antes.disponible) - 4), custodia: String(Number(antes.custodia) + 4) });

    const sinDireccion = await cobrar(cajero, { modalidad: 'DOMICILIO', direccionId: obraId, lineas: [linea('cemento', '1', { bodegaId: patioId })], pagos: [efectivo('30000')] });
    expect(sinDireccion.json().mensaje).toMatch(/Identifique al cliente/);
    const domicilio = await cobrar(cajero, { clienteId, modalidad: 'DOMICILIO', direccionId: obraId, lineas: [linea('cemento', '1', { bodegaId: patioId })], pagos: [efectivo('30000')] });
    expect(domicilio.statusCode).toBe(201);
    expect(domicilio.json().alistamientos).toEqual([{ numero: expect.any(String), bodega: 'Patio POS' }]);
    expect((await llamar('GET', cajero, `/caja/facturas/${domicilio.json().id}`)).json()).toMatchObject({ modalidad: 'DOMICILIO', direccion: 'Torre norte · Calle 100 # 20-30, Bogotá' });
  });

  it('el kit se factura como una línea y descarga sus componentes', async () => {
    const t0 = await saldo('tornillo');
    const c0 = await saldo('cemento');
    const r = await cobrar(cajero, { lineas: [linea('kit', '2')], pagos: [efectivo('100000')] });
    expect(r.statusCode).toBe(201);
    expect(await saldo('tornillo')).toMatchObject({ disponible: String(Number(t0.disponible) - 4) });
    expect(await saldo('cemento')).toMatchObject({ disponible: String(Number(c0.disponible) - 2) });
    const t = (await llamar('GET', cajero, `/caja/facturas/${r.json().id}`)).json();
    expect(t.lineas.map((l: { esComponente: boolean; total: string }) => [l.esComponente, l.total])).toEqual([
      [false, '100000.00'],
      [true, '0.00'],
      [true, '0.00'],
    ]);
    const padre = await prisma.facturaLinea.findFirstOrThrow({ where: { factura_id: r.json().id, kit_linea_padre_id: null } });
    // Costo del kit = 2 tornillos × $6.000 + 1 cemento × $18.000
    expect(padre.costo_unitario.toString()).toBe('30000');
  });

  it('dos cajas no venden la misma última unidad (CB-04)', async () => {
    const v = (await llamar('POST', cajero2, '/caja/cobros/previsualizacion', { lineas: [linea('escaso', '1')] })).json();
    expect(v.faltantes).toEqual([]);
    const [a, b] = await Promise.all([
      cobrar(cajero, { lineas: [linea('escaso', '1')], pagos: [efectivo('10000')] }),
      cobrar(cajero2, { lineas: [linea('escaso', '1')], pagos: [efectivo('10000')] }),
    ]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([201, 409]);
    expect([a, b].find((x) => x.statusCode === 409)?.json().codigo).toBe('STOCK_INSUFICIENTE');
    const despues = (await llamar('POST', cajero2, '/caja/cobros/previsualizacion', { lineas: [linea('escaso', '1')] })).json();
    expect(despues.faltantes).toEqual([{ sku: `POS-${s}-ESCASO`, disponible: '0', solicitado: '1' }]);
  });

  it('ventas del turno y registro de lo retirado del carrito (CB-07)', async () => {
    const t = (await llamar('GET', cajero, '/caja/facturas')).json();
    expect(t.facturas.length).toBeGreaterThanOrEqual(10);
    expect(t.porMedio.map((x: { medio: string }) => x.medio)).toEqual(expect.arrayContaining(['EFECTIVO', 'TRANSFERENCIA', 'CREDITO_INTERNO', 'SALDO_FAVOR']));
    const ref = `car-${randomUUID().slice(0, 8)}`;
    expect((await llamar('POST', cajero, '/caja/carrito/eventos', { carritoRef: ref, productoId: p.cemento.id, cantidad: '1', valor: '30000' })).statusCode).toBe(204);
    expect(await prisma.eventoCarrito.count({ where: { carrito_ref: ref, usuario_id: cajero.id } })).toBe(1);
  });

  it('tesorería confirma o rechaza transferencias; el cajero no confirma sus cobros', async () => {
    expect((await llamar('GET', cajero, '/caja/confirmaciones')).statusCode).toBe(403);
    const r1 = await cobrar(cajero, { lineas: [linea('tornillo', '1')], pagos: [{ medio: 'CHEQUE', valor: '11900', banco: 'Davivienda', referencia: `CH${s}` }] });
    expect(r1.statusCode).toBe(201);
    const pendientes = (await llamar('GET', gerente, '/caja/confirmaciones')).json() as { id: string; referencia: string; estado: string }[];
    const transferencia = pendientes.find((x) => x.referencia === `R${s}1`);
    const cheque = pendientes.find((x) => x.referencia === `CH${s}`);
    expect(transferencia).toMatchObject({ estado: 'PENDIENTE' });
    expect(cheque).toMatchObject({ estado: 'PENDIENTE' });

    expect((await llamar('POST', gerente, `/caja/confirmaciones/${transferencia?.id}`, { decision: 'CONFIRMAR' })).statusCode).toBe(204);
    expect((await llamar('POST', gerente, `/caja/confirmaciones/${transferencia?.id}`, { decision: 'CONFIRMAR' })).statusCode).toBe(409);
    expect((await llamar('POST', gerente, `/caja/confirmaciones/${cheque?.id}`, { decision: 'RECHAZAR', motivo: 'no' })).statusCode).toBe(400);
    expect((await llamar('POST', gerente, `/caja/confirmaciones/${cheque?.id}`, { decision: 'RECHAZAR', motivo: 'Cheque devuelto por fondos insuficientes' })).statusCode).toBe(204);
    const todas = (await llamar('GET', gerente, '/caja/confirmaciones?estado=TODAS')).json() as { id: string; estado: string; confirmadoPor: string | null; motivoRechazo: string | null }[];
    expect(todas.find((x) => x.id === cheque?.id)).toMatchObject({ estado: 'RECHAZADO', confirmadoPor: 'Prueba ADMIN', motivoRechazo: 'Cheque devuelto por fondos insuficientes' });

    // La base de datos impide que el cajero confirme lo que recibió
    const r2 = await cobrar(cajero, { lineas: [linea('tornillo', '1')], pagos: [{ medio: 'TRANSFERENCIA', valor: '11900', banco: 'Nequi', referencia: `N${s}9` }] });
    const pago = await prisma.pago.findFirstOrThrow({ where: { factura_id: r2.json().id } });
    await expect(prisma.$executeRaw`UPDATE "pago" SET "estado_confirmacion" = 'CONFIRMADO', "confirmado_por_id" = ${cajero.id}::uuid, "confirmado_en" = now() WHERE "id" = ${pago.id}::uuid`).rejects.toThrow(/no puede confirmarlo/);
    await expect(prisma.$executeRaw`UPDATE "pago" SET "valor" = 1 WHERE "id" = ${pago.id}::uuid`).rejects.toThrow(/inmutable/);
  });
});