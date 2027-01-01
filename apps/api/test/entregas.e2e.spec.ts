/**
 * E2E · RF-15 custodia y entregas, CB-02 y CB-07 sobre PostgreSQL y Redis reales: el bodeguero
 * toma y cierra la orden de alistamiento; lo alistado sale por portería con un código de un solo
 * uso que descarga custodia y físico; un faltante bloquea el SKU y ordena un conteo urgente; el
 * material en custodia se retira con vales parciales numerados que nunca superan lo pendiente,
 * ni aun en paralelo; el domicilio queda comprometido esperando la planilla, y la conciliación
 * cuadra físico = disponible + reservado + custodia.
 */
import { randomUUID } from 'node:crypto';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { contextoAperturaTurno } from '@nohemi/contracts';
import { crearPrismaClient, type PrismaClient } from '@nohemi/db';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/app.setup';
import { RELOJ, type Reloj } from '../src/comun/tiempo/reloj';
import { Argon2Hasher } from '../src/modulos/identidad/infraestructura/argon2.hasher';

const ORIGEN = { origin: 'http://localhost:3000' };
const CLAVE = 'ClaveDePrueba#2026';
const s = randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();
const FIRMA = `M10,10 L40,30 L80,12 L120,40 L160,22`;
const DIA = 24 * 3600 * 1000;
let desfase = 0;
const reloj: Reloj = { ahora: () => new Date(Date.now() + desfase) };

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
let bodeguero: Usuario;
let bodeguero2: Usuario;
let portero: Usuario;
let vendedor: Usuario;
let conductor: Usuario;
let sucursalId: string;
let mostradorId: string;
let terminalId: string;
let categoriaId: string;
let clienteId: string;
let otroClienteId: string;
let obraId: string;
let autorizadoId: string;
let ajenoId: string;
const p: Record<'tornillo' | 'cemento' | 'kit', { id: string; presentacionId: string; sku: string }> = {} as never;

async function entrar(username: string, terminal?: string): Promise<Cookies> {
  const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', headers: ORIGEN, payload: { username, password: CLAVE, ...(terminal ? { terminal } : {}) } });
  const c = login.cookies.find((x) => x.name === 'nh_sesion');
  if (!c) throw new Error(`Login fallido de ${username}: ${login.body}`);
  return { nh_sesion: c.value };
}

async function usuario(rol: string, esSupervisor = false, terminal?: string): Promise<Usuario> {
  const username = `ent_${randomUUID().slice(0, 8)}`;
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

const linea = (k: keyof typeof p, cantidad: string) => ({ productoUnidadId: p[k].presentacionId, cantidad });
const efectivo = (valor: string) => ({ medio: 'EFECTIVO', valor, recibido: valor });
const cobrar = async (datos: object) => {
  const r = await llamar('POST', cajero, '/caja/cobros', { operacionId: randomUUID(), tipoDocumento: 'POS', modalidad: 'INMEDIATA', ...datos });
  expect(r.statusCode).toBe(201);
  return r.json() as { id: string; documento: string; alistamientos: { numero: string }[] };
};
const ordenDe = async (facturaId: string) => (await prisma.ordenAlistamiento.findFirstOrThrow({ where: { factura_id: facturaId, vale_retiro_id: null } })).id;
const detalle = async (u: Usuario, id: string) => (await llamar('GET', u, `/entregas/alistamiento/${id}`)).json();

/** Toma la orden, la cierra con lo indicado por SKU (todo si no se indica) y devuelve el cierre. */
async function alistar(ordenId: string, alistado: Partial<Record<string, string>> = {}) {
  expect((await llamar('POST', bodeguero, `/entregas/alistamiento/${ordenId}/tomar`)).statusCode).toBe(204);
  const d = await detalle(bodeguero, ordenId);
  const r = await llamar('POST', bodeguero, `/entregas/alistamiento/${ordenId}/finalizar`, {
    lineas: d.lineasDetalle.map((l: { id: string; sku: string; cantidadBase: string }) => ({ lineaId: l.id, alistada: alistado[l.sku] ?? l.cantidadBase })),
  });
  expect(r.statusCode).toBe(200);
  return r.json();
}

const codigoDe = async (salidaId: string) => {
  const c = await llamar('GET', bodeguero, `/entregas/salidas/${salidaId}/comprobante`);
  expect(c.statusCode).toBe(200);
  return c.json().codigo as string;
};

const saldo = async (k: keyof typeof p) => {
  const x = await prisma.inventarioSaldo.findUniqueOrThrow({ where: { producto_id_bodega_id: { producto_id: p[k].id, bodega_id: mostradorId } } });
  return { fisico: x.fisico.toString(), disponible: x.disponible.toString(), custodia: x.custodia.toString(), bloqueado: x.bloqueado_venta };
};

const custodiaDe = async (facturaId: string) => {
  const e = (await llamar('GET', bodeguero, `/entregas/custodia/clientes/${clienteId}`)).json();
  return e.facturas.find((f: { id: string }) => f.id === facturaId) as
    | { dias: number; alerta: boolean; vales: { numero: string }[]; lineas: { facturaLineaId: string; sku: string; facturada: string; entregada: string; enProceso: string; pendiente: string }[] }
    | undefined;
};

beforeAll(async () => {
  const modulo = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(RELOJ).useValue(reloj).compile();
  app = modulo.createNestApplication<NestFastifyApplication>(new FastifyAdapter({ genReqId: () => randomUUID() }));
  await configurarApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  prisma = crearPrismaClient({ connectionString: process.env.DATABASE_URL as string });

  sucursalId = (await prisma.sucursal.create({ data: { codigo: `E${s}`, nombre: `Sede entregas ${s}` } })).id;
  mostradorId = (await prisma.bodega.create({ data: { sucursal_id: sucursalId, codigo: `E${s}-M`, nombre: 'Mostrador entregas', tipo: 'MOSTRADOR', permite_facturacion: true, permite_despacho: true } })).id;
  terminalId = (await prisma.terminal.create({ data: { codigo: `EA-${s}`, nombre: 'POS entregas', tipo: 'POS', sucursal_id: sucursalId, bodega_descarga_id: mostradorId } })).id;
  for (const [tipo, prefijo] of [
    ['TIRILLA_POS', `E${s}`],
    ['FACTURA_ELECTRONICA', `G${s}`],
  ] as const) {
    await prisma.consecutivo.create({ data: { tipo_documento: tipo, prefijo, terminal_id: terminalId, rango_desde: 1, rango_hasta: 5000, siguiente: 1 } });
  }

  gerente = await usuario('ADMIN', true);
  cajero = await usuario('CAJERO', false, `EA-${s}`);
  bodeguero = await usuario('BODEGUERO');
  bodeguero2 = await usuario('BODEGUERO');
  portero = await usuario('PORTERO');
  vendedor = await usuario('VENDEDOR');
  conductor = await usuario('CONDUCTOR');

  const m = (await llamar('GET', gerente, '/catalogo/maestros')).json() as { unidades: { id: string; codigo: string }[]; impuestos: { id: string; codigo: string }[] };
  const und = m.unidades.find((u) => u.codigo === 'UND')?.id;
  const iva = m.impuestos.find((i) => i.codigo === 'IVA19')?.id;
  categoriaId = (await llamar('POST', gerente, '/catalogo/categorias', { codigo: `E${s}`, nombre: `Entregas ${s}`, margenMinimoPct: '10' })).json().id;
  const lista = (await prisma.listaPrecio.findFirstOrThrow({ where: { es_predeterminada: true } })).id;
  const crear = async (k: keyof typeof p, precio: string, stock: number, componentes?: { productoId: string; cantidad: string }[]) => {
    const sku = `ENT-${s}-${k.toUpperCase()}`;
    const r = await llamar('POST', gerente, '/catalogo/productos', {
      sku,
      nombre: `Producto ${k} ${s}`,
      categoriaId,
      unidadBaseId: und,
      impuestoId: iva,
      ...(componentes ? { esKit: true, componentes } : {}),
      presentaciones: [{ unidadId: und, factor: '1', esCompra: !componentes, esVenta: true, predeterminadaVenta: true, codigos: [] }],
    });
    expect(r.statusCode).toBe(201);
    const presentacionId = (await prisma.productoUnidad.findFirstOrThrow({ where: { producto_id: r.json().id } })).id;
    p[k] = { id: r.json().id, presentacionId, sku };
    expect((await llamar('PUT', gerente, `/ventas/listas/${lista}/precios`, { cambios: [{ productoUnidadId: presentacionId, precio }] })).statusCode).toBe(200);
    if (!componentes) {
      await prisma.producto.update({ where: { id: r.json().id }, data: { cpp: 5000 } });
      await prisma.inventarioSaldo.create({ data: { producto_id: r.json().id, bodega_id: mostradorId, fisico: stock, disponible: stock } });
    }
  };
  // Precios sin IVA: $10.000 → $11.900; $25.210,084034 → $30.000; $42.016,806723 → $50.000
  await crear('tornillo', '10000', 100);
  await crear('cemento', '25210.084034', 60);
  await crear('kit', '42016.806723', 0, [
    { productoId: p.tornillo.id, cantidad: '2' },
    { productoId: p.cemento.id, cantidad: '1' },
  ]);

  const nit = () => `9${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  clienteId = (await llamar('POST', gerente, '/ventas/clientes', { tipoIdentificacion: 'NIT', numeroIdentificacion: nit(), razonSocial: `Constructora entregas ${s}` })).json().id;
  otroClienteId = (await llamar('POST', gerente, '/ventas/clientes', { tipoIdentificacion: 'NIT', numeroIdentificacion: nit(), razonSocial: `Otra constructora ${s}` })).json().id;
  obraId = (await llamar('POST', gerente, `/ventas/clientes/${clienteId}/obras`, { nombreObra: 'Bodega sur', direccion: 'Carrera 7 # 45-10', ciudad: 'Bogotá' })).json().id;
  const a = await llamar('POST', gerente, `/ventas/clientes/${clienteId}/autorizados`, { nombre: 'Pedro Maestro Obra', numeroIdentificacion: '79.123.456', cargo: 'Maestro de obra' });
  expect(a.statusCode).toBe(201);
  autorizadoId = a.json().id;
  ajenoId = (await llamar('POST', gerente, `/ventas/clientes/${otroClienteId}/autorizados`, { nombre: 'Luis Ajeno Pérez', numeroIdentificacion: '1020304050' })).json().id;

  const base = (await llamar('POST', cajero, '/autorizaciones', {
    accion: 'caja:entregar_base', contexto: contextoAperturaTurno(terminalId, '100000'), motivo: 'Prueba automática', supervisor: gerente.username, metodo: 'CLAVE', credencial: CLAVE,
    recursoTipo: 'terminal', recursoId: terminalId,
  })).json().id;
  expect((await llamar('POST', cajero, '/caja/turno', { baseInicial: '100000', aprobacionId: base })).statusCode).toBe(201);
});

afterAll(async () => {
  for (const k of Object.keys(p) as (keyof typeof p)[]) {
    await prisma.inventarioSaldo.updateMany({ where: { producto_id: p[k].id }, data: { fisico: 0, disponible: 0, reservado: 0, custodia: 0, bloqueado_venta: false } }).catch(() => undefined);
  }
  await prisma.producto.updateMany({ where: { id: { in: Object.values(p).map((x) => x.id) } }, data: { estado: 'INACTIVO' } });
  await prisma.categoria.updateMany({ where: { id: categoriaId }, data: { estado: 'INACTIVO' } });
  await prisma.cliente.updateMany({ where: { id: { in: [clienteId, otroClienteId] } }, data: { estado: 'INACTIVO' } });
  await prisma.consecutivo.updateMany({ where: { terminal_id: terminalId }, data: { estado: 'INACTIVO' } });
  await prisma.terminal.updateMany({ where: { sucursal_id: sucursalId }, data: { estado: 'INACTIVO' } });
  await prisma.bodega.updateMany({ where: { sucursal_id: sucursalId }, data: { estado: 'INACTIVO' } });
  await prisma.sucursal.updateMany({ where: { id: sucursalId }, data: { estado: 'INACTIVO' } });
  await app.close();
  await prisma.$disconnect();
});

describe('Alistamiento y portería (RF-15, CB-07)', () => {
  it('el bodeguero toma la orden, la alista y portería la libera una sola vez', async () => {
    const f = await cobrar({ lineas: [linea('tornillo', '3')], pagos: [efectivo('35700')] });
    const ordenId = await ordenDe(f.id);
    const lista = (await llamar('GET', bodeguero, `/entregas/alistamiento?estado=ABIERTAS&bodegaId=${mostradorId}`)).json();
    expect(lista.elementos).toEqual([expect.objectContaining({ id: ordenId, estado: 'PENDIENTE', origen: 'VENTA', modalidad: 'INMEDIATA', factura: { id: f.id, documento: f.documento }, lineas: 1 })]);
    expect((await detalle(bodeguero, ordenId)).permisos).toEqual({ tomar: true, finalizar: false });
    // El conductor edita sus entregas, pero no alista en bodega
    expect((await detalle(conductor, ordenId)).permisos).toEqual({ tomar: false, finalizar: false });
    expect((await llamar('POST', conductor, `/entregas/alistamiento/${ordenId}/tomar`)).statusCode).toBe(403);

    // Sin tomarla no se cierra; tomada por uno, el otro no la puede tomar ni cerrar
    const lineaId = (await detalle(bodeguero, ordenId)).lineasDetalle[0].id as string;
    const sinTomar = await llamar('POST', bodeguero, `/entregas/alistamiento/${ordenId}/finalizar`, { lineas: [{ lineaId, alistada: '3' }] });
    expect(sinTomar.statusCode).toBe(409);
    expect(sinTomar.json().mensaje).toBe('Tome la orden antes de cerrarla');
    expect((await llamar('POST', bodeguero, `/entregas/alistamiento/${ordenId}/tomar`)).statusCode).toBe(204);
    expect((await llamar('POST', bodeguero2, `/entregas/alistamiento/${ordenId}/tomar`)).statusCode).toBe(409);
    const d = await detalle(bodeguero, ordenId);
    expect(d).toMatchObject({ estado: 'EN_ALISTAMIENTO', asignadoA: 'Prueba BODEGUERO', permisos: { tomar: false, finalizar: true } });
    expect(d.lineasDetalle).toEqual([expect.objectContaining({ sku: p.tornillo.sku, cantidadBase: '3', alistadaBase: '0' })]);
    expect((await llamar('POST', bodeguero2, `/entregas/alistamiento/${ordenId}/finalizar`, { lineas: [{ lineaId: d.lineasDetalle[0].id, alistada: '3' }] })).statusCode).toBe(403);
    expect((await llamar('POST', bodeguero, `/entregas/alistamiento/${ordenId}/finalizar`, { lineas: [{ lineaId: d.lineasDetalle[0].id, alistada: '4' }] })).statusCode).toBe(400);

    const cierre = await llamar('POST', bodeguero, `/entregas/alistamiento/${ordenId}/finalizar`, { lineas: [{ lineaId: d.lineasDetalle[0].id, alistada: '3' }], observaciones: 'Zona de entrega 2' });
    expect(cierre.statusCode).toBe(200);
    expect(cierre.json()).toMatchObject({ estado: 'ALISTADA', salida: { numero: expect.stringMatching(/^OS-\d{6}$/) }, faltantes: [], conteo: null, esperaDespacho: false });
    const salidaId = cierre.json().salida.id as string;
    // Alistado no es entregado: la mercancía sigue en custodia hasta cruzar portería
    expect(await saldo('tornillo')).toEqual({ fisico: '100', disponible: '97', custodia: '3', bloqueado: false });

    const comp = (await llamar('GET', bodeguero, `/entregas/salidas/${salidaId}/comprobante`)).json();
    expect(comp).toMatchObject({ tipo: 'RETIRO_INMEDIATO', estado: 'CARGADO', alistamiento: d.numero, porteria: null, lineas: [{ sku: p.tornillo.sku, cantidadBase: '3' }] });
    expect(comp.codigo).toMatch(/^OS\d{6}-[A-Z2-7]{16}$/);
    expect(comp.qr).toMatch(/^data:image\/png;base64,/);
    expect((await prisma.ordenSalida.findUniqueOrThrow({ where: { id: salidaId } })).qr_token_hash).not.toContain(comp.codigo);

    // Un código inventado con el mismo número no corresponde a nada
    const falso = `${comp.codigo.slice(0, -4)}AAAA`;
    expect((await llamar('POST', portero, '/entregas/porteria/consulta', { codigo: falso })).statusCode).toBe(404);
    expect((await llamar('POST', cajero, '/entregas/porteria/consulta', { codigo: comp.codigo })).statusCode).toBe(403);

    const vista = await llamar('POST', portero, '/entregas/porteria/consulta', { codigo: comp.codigo.toLowerCase() });
    expect(vista.json()).toMatchObject({ puedeAutorizar: true, motivo: null, salida: { numero: comp.numero, factura: { documento: f.documento } } });
    const sale = await llamar('POST', portero, '/entregas/porteria/salida', { codigo: comp.codigo });
    expect(sale.statusCode).toBe(200);
    expect(sale.json()).toMatchObject({ numero: comp.numero });

    // Sale del físico y de la custodia; la factura registra lo entregado
    expect(await saldo('tornillo')).toEqual({ fisico: '97', disponible: '97', custodia: '0', bloqueado: false });
    const fl = await prisma.facturaLinea.findFirstOrThrow({ where: { factura_id: f.id } });
    expect(fl.cantidad_entregada_base.toString()).toBe('3');
    const cs = await prisma.custodiaSaldo.findUniqueOrThrow({ where: { factura_linea_id: fl.id }, include: { movimiento_custodias: true } });
    expect(cs.cantidad_entregada.toString()).toBe('3');
    expect(cs.movimiento_custodias.map((x) => x.tipo).sort()).toEqual(['INGRESO_FACTURA', 'RETIRO']);

    // CB-07: el mismo papel no saca mercancía dos veces y el intento queda en la bitácora
    const otraVez = await llamar('POST', portero, '/entregas/porteria/salida', { codigo: comp.codigo });
    expect(otraVez.statusCode).toBe(409);
    expect(otraVez.json()).toMatchObject({ codigo: 'QR_UTILIZADO' });
    expect((await llamar('POST', portero, '/entregas/porteria/consulta', { codigo: comp.codigo })).json()).toMatchObject({
      puedeAutorizar: false,
      motivo: expect.stringMatching(/ya salió/),
      salida: { estado: 'ENTREGADO', porteria: { por: 'Prueba PORTERO' } },
    });
    expect(await prisma.eventoAuditoria.count({ where: { entidad_id: salidaId, accion: 'REESCANEO_PORTERIA' } })).toBe(2);
    expect((await llamar('GET', bodeguero, `/entregas/salidas/${salidaId}/comprobante`)).json()).toMatchObject({ codigo: null, qr: null });
    expect((await llamar('GET', bodeguero, '/entregas/alistamiento?estado=TERMINADAS')).json().elementos.some((o: { id: string }) => o.id === ordenId)).toBe(true);
  });

  it('CB-02: el faltante bloquea el SKU, ordena conteo urgente y lo no encontrado sigue en custodia', async () => {
    const f = await cobrar({ clienteId, lineas: [linea('cemento', '4')], pagos: [efectivo('120000')] });
    const cierre = await alistar(await ordenDe(f.id), { [p.cemento.sku]: '1' });
    expect(cierre).toMatchObject({ estado: 'CON_FALTANTE', faltantes: [{ sku: p.cemento.sku, faltante: '3' }], conteo: expect.stringMatching(/^CC-/) });
    expect(await saldo('cemento')).toMatchObject({ custodia: '4', bloqueado: true });
    const conteo = await prisma.conteoCiclico.findFirstOrThrow({ where: { numero: cierre.conteo }, include: { conteo_lineas: true } });
    expect(conteo).toMatchObject({ bodega_id: mostradorId, es_urgente: true });
    expect(conteo.conteo_lineas.map((l) => l.producto_id)).toEqual([p.cemento.id]);
    // El SKU bloqueado no se vende mientras se cuenta
    const bloqueado = await llamar('POST', cajero, '/caja/cobros/previsualizacion', { lineas: [linea('cemento', '1')] });
    expect(bloqueado.json().faltantes).toEqual([{ sku: p.cemento.sku, disponible: '0', solicitado: '1' }]);

    await prisma.inventarioSaldo.update({ where: { producto_id_bodega_id: { producto_id: p.cemento.id, bodega_id: mostradorId } }, data: { bloqueado_venta: false, motivo_bloqueo: null } });
    const codigo = await codigoDe(cierre.salida.id);
    expect((await llamar('POST', portero, '/entregas/porteria/salida', { codigo })).statusCode).toBe(200);
    const c = await custodiaDe(f.id);
    expect(c?.lineas).toEqual([expect.objectContaining({ facturada: '4', entregada: '1', enProceso: '0', pendiente: '3' })]);
  });

  it('un kit vendido se da por entregado en la proporción de sus componentes', async () => {
    const f = await cobrar({ lineas: [linea('kit', '2')], pagos: [efectivo('100000')] });
    const d = await detalle(bodeguero, await ordenDe(f.id));
    expect(d.lineasDetalle.map((l: { sku: string; cantidadBase: string }) => [l.sku, l.cantidadBase]).sort()).toEqual([
      [p.cemento.sku, '2'],
      [p.tornillo.sku, '4'],
    ]);
    const cierre = await alistar(d.id);
    expect((await llamar('POST', portero, '/entregas/porteria/salida', { codigo: await codigoDe(cierre.salida.id) })).statusCode).toBe(200);
    const padre = await prisma.facturaLinea.findFirstOrThrow({ where: { factura_id: f.id, producto_id: p.kit.id } });
    expect(padre.cantidad_entregada_base.toString()).toBe('2');
  });

  it('el domicilio queda alistado esperando su ruta, sin QR para el cliente y con la mercancía comprometida', async () => {
    const f = await cobrar({ clienteId, modalidad: 'DOMICILIO', direccionId: obraId, lineas: [linea('tornillo', '5')], pagos: [efectivo('59500')] });
    const cierre = await alistar(await ordenDe(f.id));
    expect(cierre).toMatchObject({ estado: 'ALISTADA', salida: { numero: expect.stringMatching(/^OS-\d{6}$/) }, esperaDespacho: true });
    // El código del domicilio va en el manifiesto de su ruta, no en un comprobante para el cliente
    expect((await llamar('GET', bodeguero, `/entregas/salidas/${cierre.salida.id}/comprobante`)).json()).toMatchObject({ tipo: 'DOMICILIO', estado: 'CARGADO', codigo: null, qr: null, ruta: null });
    const c = await custodiaDe(f.id);
    expect(c?.lineas[0]).toMatchObject({ facturada: '5', enProceso: '5', pendiente: '0' });
    const vale = await llamar('POST', cajero, '/entregas/vales', {
      facturaId: f.id, personaAutorizadaId: autorizadoId, lineas: [{ facturaLineaId: c?.lineas[0]?.facturaLineaId, cantidad: '1' }], firma: { tipo: 'FISICA' }, identificacionVerificada: true,
    });
    expect(vale.statusCode).toBe(409);
    expect(vale.json()).toMatchObject({ codigo: 'CUSTODIA_EXCEDIDA' });
  });
});

describe('Custodia y vales de retiro parcial (RF-15)', () => {
  let facturaId: string;
  let lineaId: string;

  it('lo facturado sin llevar queda en custodia del cliente con sus autorizados', async () => {
    const f = await cobrar({ clienteId, modalidad: 'PARCIAL', entregasAhora: [], lineas: [linea('cemento', '10')], pagos: [efectivo('300000')] });
    expect(f.alistamientos).toEqual([]);
    facturaId = f.id;
    const e = (await llamar('GET', cajero, `/entregas/custodia/clientes/${clienteId}`)).json();
    expect(e).toMatchObject({ cliente: { razonSocial: `Constructora entregas ${s}` }, diasAlerta: 60, autorizados: [{ id: autorizadoId, nombre: 'Pedro Maestro Obra', identificacion: '79123456' }] });
    const c = e.facturas.find((x: { id: string }) => x.id === facturaId);
    expect(c).toMatchObject({ documento: f.documento, dias: 0, alerta: false, vales: [] });
    expect(c.lineas).toEqual([expect.objectContaining({ sku: p.cemento.sku, facturada: '10', entregada: '0', pendiente: '10', bodega: { id: mostradorId, nombre: 'Mostrador entregas' } })]);
    lineaId = c.lineas[0].facturaLineaId;
    expect((await llamar('GET', vendedor, `/entregas/custodia/clientes/${clienteId}`)).statusCode).toBe(200);
  });

  it('el vale exige persona del cliente, documento verificado, firma y no excede lo pendiente', async () => {
    const vale = (extra: object) => ({ facturaId, personaAutorizadaId: autorizadoId, lineas: [{ facturaLineaId: lineaId, cantidad: '6' }], firma: { tipo: 'DIGITAL', trazo: FIRMA }, identificacionVerificada: true, ...extra });
    expect((await llamar('POST', vendedor, '/entregas/vales', vale({}))).statusCode).toBe(403);
    expect((await llamar('POST', cajero, '/entregas/vales', vale({ identificacionVerificada: false }))).statusCode).toBe(400);
    expect((await llamar('POST', cajero, '/entregas/vales', vale({ firma: { tipo: 'DIGITAL', trazo: 'M1' } }))).statusCode).toBe(400);
    const ajeno = await llamar('POST', cajero, '/entregas/vales', vale({ personaAutorizadaId: ajenoId }));
    expect(ajeno.statusCode).toBe(400);
    expect(ajeno.json().mensaje).toMatch(/no está autorizada/);
    const excede = await llamar('POST', cajero, '/entregas/vales', vale({ lineas: [{ facturaLineaId: lineaId, cantidad: '11' }] }));
    expect(excede.statusCode).toBe(409);
    expect(excede.json()).toMatchObject({ codigo: 'CUSTODIA_EXCEDIDA', mensaje: `${p.cemento.sku}: quedan 10 por retirar y se piden 11` });

    const r = await llamar('POST', cajero, '/entregas/vales', vale({ observaciones: 'Retira en camioneta' }));
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ numero: expect.stringMatching(/^VR-\d{6}$/), alistamiento: { numero: expect.stringMatching(/^AL-\d{6}$/), bodega: 'Mostrador entregas' } });
    // Lo que está en alistamiento ya no se puede volver a pedir
    const otro = await llamar('POST', cajero, '/entregas/vales', vale({ lineas: [{ facturaLineaId: lineaId, cantidad: '5' }] }));
    expect(otro.statusCode).toBe(409);
    expect(otro.json().mensaje).toBe(`${p.cemento.sku}: quedan 4 por retirar y se piden 5`);

    const v = (await llamar('GET', bodeguero, `/entregas/vales/${r.json().id}`)).json();
    expect(v).toMatchObject({
      numero: r.json().numero,
      persona: { nombre: 'Pedro Maestro Obra', identificacion: '79123456', cargo: 'Maestro de obra' },
      firmaTrazo: FIRMA,
      firmaFisica: false,
      emitidoPor: 'Prueba CAJERO',
      lineas: [{ sku: p.cemento.sku, cantidad: '6', pendienteDespues: '4' }],
      alistamiento: { estado: 'PENDIENTE' },
      salida: null,
    });
    const v2 = await prisma.valeRetiro.findUniqueOrThrow({ where: { id: r.json().id } });
    expect(v2.identificacion_verificada).toBe(true);
    await expect(prisma.$executeRaw`UPDATE "vale_retiro" SET "observaciones" = 'cambio' WHERE "id" = ${v2.id}::uuid`).rejects.toThrow();

    // El vale sale por portería como retiro parcial
    const orden = await prisma.ordenAlistamiento.findUniqueOrThrow({ where: { vale_retiro_id: v2.id } });
    const lista = (await llamar('GET', bodeguero, `/entregas/alistamiento?q=${r.json().numero}`)).json();
    expect(lista.elementos).toEqual([expect.objectContaining({ id: orden.id, origen: 'VALE', vale: r.json().numero })]);
    const cierre = await alistar(orden.id);
    const comp = (await llamar('GET', bodeguero, `/entregas/salidas/${cierre.salida.id}/comprobante`)).json();
    expect(comp).toMatchObject({ tipo: 'RETIRO_PARCIAL', vale: { numero: r.json().numero, persona: 'Pedro Maestro Obra' } });
    expect((await llamar('POST', portero, '/entregas/porteria/salida', { codigo: comp.codigo })).statusCode).toBe(200);
    const mov = await prisma.movimientoCustodia.findFirstOrThrow({ where: { vale_retiro_id: v2.id } });
    expect(mov).toMatchObject({ tipo: 'RETIRO' });
    expect((await custodiaDe(facturaId))?.lineas[0]).toMatchObject({ entregada: '6', enProceso: '0', pendiente: '4' });
    expect((await llamar('GET', bodeguero, `/entregas/vales/${r.json().id}`)).json().salida).toMatchObject({ estado: 'ENTREGADO' });
  });

  it('dos vales simultáneos por el mismo saldo: solo uno pasa', async () => {
    const pedir = () =>
      llamar('POST', cajero, '/entregas/vales', { facturaId, personaAutorizadaId: autorizadoId, lineas: [{ facturaLineaId: lineaId, cantidad: '3' }], firma: { tipo: 'FISICA' }, identificacionVerificada: true });
    const r = await Promise.all([pedir(), pedir()]);
    expect(r.map((x) => x.statusCode).sort()).toEqual([201, 409]);
    expect((await custodiaDe(facturaId))?.lineas[0]).toMatchObject({ enProceso: '3', pendiente: '1' });
    expect((await custodiaDe(facturaId))?.vales).toHaveLength(2);
  });

  it('antigüedad con alerta por días y conciliación que cuadra', async () => {
    const ant = (await llamar('GET', bodeguero, '/entregas/custodia/antiguedad')).json();
    expect(ant.elementos.find((x: { factura: { id: string } }) => x.factura.id === facturaId)).toMatchObject({ dias: 0, alerta: false, lineas: 1, unidades: '4' });
    // 61 días después la factura entra en alerta (parámetro custodia.dias_alerta = 60)
    try {
      desfase = 61 * DIA;
      const despues = { ...bodeguero, cookies: await entrar(bodeguero.username) };
      const conAlerta = (await llamar('GET', despues, '/entregas/custodia/antiguedad')).json();
      expect(conAlerta.elementos.find((x: { factura: { id: string } }) => x.factura.id === facturaId)).toMatchObject({ dias: 61, alerta: true });
      expect((await llamar('GET', despues, `/entregas/custodia/clientes/${clienteId}`)).json().facturas.find((x: { id: string }) => x.id === facturaId)).toMatchObject({ alerta: true });
    } finally {
      desfase = 0;
    }

    // Cemento en custodia: 4 de esta factura + 3 que no se encontraron al alistar (CB-02)
    const c = (await llamar('GET', bodeguero, `/entregas/custodia/conciliacion?bodegaId=${mostradorId}`)).json();
    expect(c).toMatchObject({ descuadres: 0 });
    expect(c.filas.find((x: { producto: { sku: string } }) => x.producto.sku === p.cemento.sku)).toMatchObject({ custodia: '7', custodiaDocumentos: '7', diferencia: '0', cuadra: true });
    // Un descuadre provocado aparece en el informe
    await prisma.$executeRaw`UPDATE "inventario_saldo" SET "custodia" = "custodia" + 1, "fisico" = "fisico" + 1 WHERE "producto_id" = ${p.cemento.id}::uuid AND "bodega_id" = ${mostradorId}::uuid`;
    const mal = (await llamar('GET', bodeguero, `/entregas/custodia/conciliacion?bodegaId=${mostradorId}&soloDescuadres=true`)).json();
    expect(mal.filas).toEqual([expect.objectContaining({ producto: expect.objectContaining({ sku: p.cemento.sku }), diferencia: '1', cuadra: false })]);
    await prisma.$executeRaw`UPDATE "inventario_saldo" SET "custodia" = "custodia" - 1, "fisico" = "fisico" - 1 WHERE "producto_id" = ${p.cemento.id}::uuid AND "bodega_id" = ${mostradorId}::uuid`;
  });
});