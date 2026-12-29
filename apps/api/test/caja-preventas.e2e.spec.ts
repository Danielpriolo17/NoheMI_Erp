/**
 * E2E · RF-18 apertura de turno y RF-14a preventa de mostrador sobre PostgreSQL y Redis reales:
 * el turno solo se abre en una terminal POS con la base entregada por un supervisor (autorización
 * atada a la terminal y al valor), una vez por terminal y por cajero; la preventa liquida con los
 * precios del POS, exige autorización para descuentos fuera del libre, alerta faltantes, respeta
 * el alcance PROPIO del vendedor, se busca por ticket desde la caja, se anula y vence sola.
 */
import { randomUUID } from 'node:crypto';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { contextoAperturaTurno, contextoDescuentosVenta } from '@nohemi/contracts';
import { crearPrismaClient, type PrismaClient } from '@nohemi/db';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/app.setup';
import { RELOJ, type Reloj } from '../src/comun/tiempo/reloj';
import { Argon2Hasher } from '../src/modulos/identidad/infraestructura/argon2.hasher';
import { VencerPreventas } from '../src/modulos/ventas/aplicacion/vencer-preventas.servicio';

const ORIGEN = { origin: 'http://localhost:3000' };
const CLAVE = 'ClaveDePrueba#2026';
const s = randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();
const HORA = 3_600_000;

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
let cajero2: Usuario;
let vendedor: Usuario;
let vendedor2: Usuario;
let bodeguero: Usuario;
let sucursalId: string;
let bodegaId: string;
let terminalId: string;
let terminal2Id: string;
let categoriaId: string;
let clienteId: string;
const productos: { id: string; presentacionId: string }[] = [];

async function entrar(username: string, terminal?: string): Promise<Cookies> {
  const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', headers: ORIGEN, payload: { username, password: CLAVE, ...(terminal ? { terminal } : {}) } });
  const c = login.cookies.find((x) => x.name === 'nh_sesion');
  if (!c) throw new Error(`Login fallido de ${username}: ${login.body}`);
  return { nh_sesion: c.value };
}

async function usuario(rol: string, esSupervisor = false, terminal?: string): Promise<Usuario> {
  const username = `caja_${randomUUID().slice(0, 8)}`;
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

/** El cajero pide en su caja que el supervisor apruebe la base exacta para esta terminal. */
const autorizarBase = (u: Usuario, terminal: string, base: string, supervisor = gerente.username) =>
  llamar('POST', u, '/autorizaciones', {
    accion: 'caja:entregar_base', recursoTipo: 'terminal', recursoId: terminal, contexto: contextoAperturaTurno(terminal, base),
    motivo: 'Apertura del turno', supervisor, metodo: 'CLAVE', credencial: CLAVE,
  });

const crearPreventa = (u: Usuario, lineas: object[], extra: object = {}) => llamar('POST', u, '/ventas/preventas', { sucursalId, lineas, ...extra });

beforeAll(async () => {
  const modulo = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(RELOJ).useValue(reloj).compile();
  app = modulo.createNestApplication<NestFastifyApplication>(new FastifyAdapter({ genReqId: () => randomUUID() }));
  await configurarApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  prisma = crearPrismaClient({ connectionString: process.env.DATABASE_URL as string });

  sucursalId = (await prisma.sucursal.create({ data: { codigo: `C${s}`, nombre: `Sede caja ${s}` } })).id;
  bodegaId = (await prisma.bodega.create({ data: { sucursal_id: sucursalId, codigo: `C${s}-M`, nombre: 'Mostrador caja', tipo: 'MOSTRADOR', permite_facturacion: true } })).id;
  terminalId = (await prisma.terminal.create({ data: { codigo: `CJ-${s}`, nombre: 'Caja e2e', tipo: 'POS', sucursal_id: sucursalId, bodega_descarga_id: bodegaId } })).id;
  terminal2Id = (await prisma.terminal.create({ data: { codigo: `CK-${s}`, nombre: 'Caja e2e 2', tipo: 'POS', sucursal_id: sucursalId, bodega_descarga_id: bodegaId } })).id;
  await prisma.terminal.create({ data: { codigo: `VD-${s}`, nombre: 'Mostrador vendedor', tipo: 'VENDEDOR', sucursal_id: sucursalId } });

  gerente = await usuario('ADMIN', true);
  cajero = await usuario('CAJERO', false, `CJ-${s}`);
  cajero2 = await usuario('CAJERO', false, `CK-${s}`);
  vendedor = await usuario('VENDEDOR', false, `VD-${s}`);
  vendedor2 = await usuario('VENDEDOR');
  bodeguero = await usuario('BODEGUERO');

  const m = (await llamar('GET', gerente, '/catalogo/maestros')).json() as { unidades: { id: string; codigo: string }[]; impuestos: { id: string; codigo: string }[] };
  const und = m.unidades.find((u) => u.codigo === 'UND')?.id;
  const iva = m.impuestos.find((i) => i.codigo === 'IVA19')?.id;
  categoriaId = (await llamar('POST', gerente, '/catalogo/categorias', { codigo: `C${s}`, nombre: `Caja ${s}`, margenMinimoPct: '10' })).json().id;
  const mostrador = (await prisma.listaPrecio.findFirstOrThrow({ where: { es_predeterminada: true } })).id;
  for (const [n, precio, stock] of [
    [1, '10000', 20],
    [2, '25210.084034', 5],
  ] as const) {
    const p = await llamar('POST', gerente, '/catalogo/productos', {
      sku: `CJA-${s}-${n}`,
      nombre: `Producto caja ${n} ${s}`,
      categoriaId,
      unidadBaseId: und,
      impuestoId: iva,
      presentaciones: [{ unidadId: und, factor: '1', esCompra: true, esVenta: true, predeterminadaVenta: true, codigos: [] }],
    });
    expect(p.statusCode).toBe(201);
    const presentacionId = (await prisma.productoUnidad.findFirstOrThrow({ where: { producto_id: p.json().id } })).id;
    productos.push({ id: p.json().id, presentacionId });
    expect((await llamar('PUT', gerente, `/ventas/listas/${mostrador}/precios`, { cambios: [{ productoUnidadId: presentacionId, precio }] })).statusCode).toBe(200);
    await prisma.producto.update({ where: { id: p.json().id }, data: { cpp: Number(precio) * 0.6 } });
    await prisma.inventarioSaldo.create({ data: { producto_id: p.json().id, bodega_id: bodegaId, fisico: stock, disponible: stock } });
  }
  const nit = `9${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  clienteId = (await llamar('POST', gerente, '/ventas/clientes', { tipoIdentificacion: 'NIT', numeroIdentificacion: nit, razonSocial: `Ferreobras Caja ${s}` })).json().id;
});

afterAll(async () => {
  // Nada se borra: las preventas abiertas las anula el cierre global de las pruebas
  desfase = 0;
  for (const p of productos) {
    await prisma.inventarioSaldo.update({ where: { producto_id_bodega_id: { producto_id: p.id, bodega_id: bodegaId } }, data: { fisico: 0, disponible: 0 } }).catch(() => undefined);
  }
  await prisma.producto.updateMany({ where: { id: { in: productos.map((p) => p.id) } }, data: { estado: 'INACTIVO' } });
  await prisma.categoria.updateMany({ where: { id: categoriaId }, data: { estado: 'INACTIVO' } });
  await prisma.cliente.updateMany({ where: { id: clienteId }, data: { estado: 'INACTIVO' } });
  await prisma.terminal.updateMany({ where: { sucursal_id: sucursalId }, data: { estado: 'INACTIVO' } });
  await prisma.bodega.updateMany({ where: { id: bodegaId }, data: { estado: 'INACTIVO' } });
  await prisma.sucursal.updateMany({ where: { id: sucursalId }, data: { estado: 'INACTIVO' } });
  await app.close();
  await prisma.$disconnect();
});

describe('Apertura de turno de caja (RF-18)', () => {
  it('informa el estado de la caja de la sesión y quién puede abrir', async () => {
    const e = (await llamar('GET', cajero, '/caja/turno')).json();
    expect(e).toMatchObject({ terminal: { id: terminalId, codigo: `CJ-${s}`, tipo: 'POS' }, turno: null, puedeAbrir: true, motivo: null, baseSugerida: '200000.00', baseMaxima: '2000000.00' });
    expect((await llamar('GET', vendedor, '/caja/turno')).statusCode).toBe(403);
    expect((await llamar('GET', gerente, '/caja/turno')).json()).toMatchObject({ terminal: null, puedeAbrir: false, motivo: 'Su rol no abre turnos de caja' });
    const sinTerminal = await usuario('CAJERO');
    expect((await llamar('GET', sinTerminal, '/caja/turno')).json().motivo).toMatch(/terminal POS/);
  });

  it('exige la autorización del supervisor atada a la terminal y a la base exacta', async () => {
    expect((await llamar('POST', cajero, '/caja/turno', { baseInicial: '200000' })).statusCode).toBe(400);
    const otra = await autorizarBase(cajero, terminalId, '150000');
    expect(otra.statusCode).toBe(201);
    const r = await llamar('POST', cajero, '/caja/turno', { baseInicial: '200000', aprobacionId: otra.json().id });
    expect(r.statusCode).toBe(409);
    expect(r.json().codigo).toBe('APROBACION_INVALIDA');
    // Un cajero no es supervisor: no puede aprobar la base de otro
    expect((await autorizarBase(cajero2, terminal2Id, '100000', cajero.username)).statusCode).toBeGreaterThanOrEqual(400);
    const tope = await autorizarBase(cajero, terminalId, '2500000');
    const excedida = await llamar('POST', cajero, '/caja/turno', { baseInicial: '2500000', aprobacionId: tope.json().id });
    expect(excedida.statusCode).toBe(400);
  });

  it('abre el turno: la base la entrega el supervisor y la terminal queda ocupada', async () => {
    const a = await autorizarBase(cajero, terminalId, '200000');
    const r = await llamar('POST', cajero, '/caja/turno', { baseInicial: '200000', aprobacionId: a.json().id, observaciones: 'Billetes de $10.000 y monedas' });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ estado: 'ABIERTO', baseInicial: '200000.00', cajero: { id: cajero.id }, baseEntregadaPor: { id: gerente.id }, terminal: { codigo: `CJ-${s}` } });
    expect((await llamar('POST', cajero, '/caja/turno', { baseInicial: '200000', aprobacionId: a.json().id })).statusCode).toBe(409);

    const e = (await llamar('GET', cajero, '/caja/turno')).json();
    expect(e).toMatchObject({ esPropio: true, puedeAbrir: false, motivo: null, turno: { id: r.json().id } });

    // El mismo cajero en otra terminal no abre un segundo turno
    const enOtra = { ...cajero, cookies: await entrar(cajero.username, `CK-${s}`) };
    const otra = (await llamar('GET', enOtra, '/caja/turno')).json();
    expect(otra).toMatchObject({ puedeAbrir: false, turnoEnOtraTerminal: { terminal: `CJ-${s}` } });

    // Otro cajero que entra en la terminal ocupada ve el turno ajeno
    const ajeno = { ...cajero2, cookies: await entrar(cajero2.username, `CJ-${s}`) };
    expect((await llamar('GET', ajeno, '/caja/turno')).json()).toMatchObject({ esPropio: false, puedeAbrir: false, motivo: null });

    const auditoria = await prisma.eventoAuditoria.findFirst({ where: { entidad: 'turno_caja', entidad_id: r.json().id } });
    expect(auditoria?.accion).toBe('ABRIR_TURNO');
  });

  it('la base de datos protege la apertura: inmutable y solo en terminales POS activas', async () => {
    const t = await prisma.turnoCaja.findFirstOrThrow({ where: { terminal_id: terminalId } });
    await expect(prisma.$executeRaw`UPDATE "turno_caja" SET "base_inicial" = 1 WHERE "id" = ${t.id}::uuid`).rejects.toThrow(/inmutables/);
    const vendedorTerminal = await prisma.terminal.findFirstOrThrow({ where: { codigo: `VD-${s}` } });
    await expect(
      prisma.$executeRaw`INSERT INTO "turno_caja" ("id", "terminal_id", "cajero_id", "sucursal_id", "base_inicial", "base_entregada_por_id", "terminal_abierto_id", "cajero_abierto_id")
        VALUES (gen_random_uuid(), ${vendedorTerminal.id}::uuid, ${cajero2.id}::uuid, ${sucursalId}::uuid, 0, ${gerente.id}::uuid, ${vendedorTerminal.id}::uuid, ${cajero2.id}::uuid)`,
    ).rejects.toThrow(/terminal POS/);
  });
});

describe('Preventa de mostrador (RF-14a)', () => {
  let id: string;
  let ticket: string;

  it('el vendedor genera el ticket con los precios del POS, sin descontar inventario', async () => {
    const opciones = (await llamar('GET', vendedor, '/ventas/preventas/opciones')).json();
    expect(opciones).toMatchObject({ sucursalPredeterminada: sucursalId, vigenciaHoras: 12, descuentoLibrePct: '5.00' });
    expect((await llamar('GET', bodeguero, '/ventas/preventas')).statusCode).toBe(403);
    const repetida = await crearPreventa(vendedor, [
      { productoUnidadId: productos[0]?.presentacionId, cantidad: '1' },
      { productoUnidadId: productos[0]?.presentacionId, cantidad: '2' },
    ]);
    expect(repetida.statusCode).toBe(400);

    const r = await crearPreventa(vendedor, [
      { productoUnidadId: productos[0]?.presentacionId, cantidad: '3', descuentoManualPct: '5' },
      { productoUnidadId: productos[1]?.presentacionId, cantidad: '2' },
    ], { observaciones: 'Cliente espera en la fila 2' });
    expect(r.statusCode).toBe(201);
    id = r.json().id;
    ticket = r.json().codigoTicket;
    expect(ticket).toMatch(/^PV\d{8}$/);
    // 3 × 10.000 × 0,95 = 28.500 + 2 × 25.210,08 = 50.420,17 → 78.920,17 + IVA 14.994,83
    expect(r.json()).toMatchObject({ total: '93915.00', recalculada: false });

    const d = (await llamar('GET', vendedor, `/ventas/preventas/${id}`)).json();
    expect(d).toMatchObject({ estado: 'ABIERTA', cliente: null, subtotal: '78920.17', impuestos: '14994.83', observaciones: 'Cliente espera en la fila 2', descuentoAutorizado: false });
    expect(d.permisos).toEqual({ anular: true, cobrar: false });
    expect(d.lineasDetalle[0]).toMatchObject({ orden: 1, sku: `CJA-${s}-1`, descuentoManualPct: '5.00', precioUnitarioConIva: '11305.00', disponibleBase: '20', bodega: { id: bodegaId } });
    expect(d.lineasDetalle[1]).toMatchObject({ precioUnitarioConIva: '30000.00', total: '60000.00' });
    const saldo = await prisma.inventarioSaldo.findUniqueOrThrow({ where: { producto_id_bodega_id: { producto_id: productos[0]?.id as string, bodega_id: bodegaId } } });
    expect(saldo.disponible.toString()).toBe('20');
  });

  it('descuento fuera del libre exige autorización; no se entregan tickets sin existencias', async () => {
    const lineas = [{ productoUnidadId: productos[0]?.presentacionId, cantidad: '2', descuentoManualPct: '15' }];
    const sin = await crearPreventa(vendedor, lineas, { clienteId });
    expect(sin.statusCode).toBe(428);
    expect(sin.json().codigo).toBe('REQUIERE_APROBACION');
    const contexto = contextoDescuentosVenta(clienteId, [{ productoUnidadId: productos[0]?.presentacionId as string, descuentoManualPct: '15' }]);
    const a = await llamar('POST', vendedor, '/autorizaciones', { accion: 'venta:descuento_extra', contexto, motivo: 'Cliente frecuente', supervisor: gerente.username, metodo: 'CLAVE', credencial: CLAVE });
    expect(a.statusCode).toBe(201);
    const conOtroCliente = await crearPreventa(vendedor, lineas, { aprobacionId: a.json().id });
    expect(conOtroCliente.statusCode).toBe(409);
    const a2 = await llamar('POST', vendedor, '/autorizaciones', { accion: 'venta:descuento_extra', contexto, motivo: 'Cliente frecuente', supervisor: gerente.username, metodo: 'CLAVE', credencial: CLAVE });
    const ok = await crearPreventa(vendedor, lineas, { clienteId, aprobacionId: a2.json().id });
    expect(ok.statusCode).toBe(201);
    const d = (await llamar('GET', vendedor, `/ventas/preventas/${ok.json().id}`)).json();
    expect(d).toMatchObject({ descuentoAutorizado: true, cliente: { id: clienteId } });

    const corto = await crearPreventa(vendedor, [{ productoUnidadId: productos[1]?.presentacionId, cantidad: '6' }]);
    expect(corto.statusCode).toBe(409);
    expect(corto.json()).toMatchObject({ codigo: 'STOCK_INSUFICIENTE', detalle: { disponible: '5', solicitado: '6' } });
    await prisma.inventarioSaldo.update({ where: { producto_id_bodega_id: { producto_id: productos[1]?.id as string, bodega_id: bodegaId } }, data: { bloqueado_venta: true } });
    const bloqueado = await crearPreventa(vendedor, [{ productoUnidadId: productos[1]?.presentacionId, cantidad: '1' }]);
    expect(bloqueado.json().codigo).toBe('SKU_BLOQUEADO');
    await prisma.inventarioSaldo.update({ where: { producto_id_bodega_id: { producto_id: productos[1]?.id as string, bodega_id: bodegaId } }, data: { bloqueado_venta: false } });
  });

  it('alcance: otro vendedor no la ve; la caja la busca por ticket y ve la fila de la sede', async () => {
    expect((await llamar('GET', vendedor2, `/ventas/preventas/${id}`)).statusCode).toBe(404);
    expect((await llamar('GET', vendedor2, '/ventas/preventas')).json().elementos.map((x: { id: string }) => x.id)).not.toContain(id);
    const porTicket = await llamar('GET', cajero, `/ventas/preventas/ticket/${ticket.toLowerCase()}`);
    expect(porTicket.statusCode).toBe(200);
    expect(porTicket.json()).toMatchObject({ id, permisos: { anular: true, cobrar: true } });
    expect((await llamar('GET', cajero, '/ventas/preventas/ticket/PV99999999')).statusCode).toBe(404);
    expect((await llamar('GET', cajero, '/ventas/preventas/ticket/ABC')).statusCode).toBe(400);
    const fila = (await llamar('GET', cajero, `/ventas/preventas?q=${ticket}`)).json();
    expect(fila.elementos).toHaveLength(1);
    expect(fila.elementos[0]).toMatchObject({ codigoTicket: ticket, lineas: 2, vendedor: { id: vendedor.id } });
  });

  it('las líneas son inalterables en la base de datos; solo cambia el estado', async () => {
    await expect(prisma.$executeRaw`UPDATE "preventa_linea" SET "cantidad" = 1 WHERE "preventa_id" = ${id}::uuid`).rejects.toThrow();
    await expect(prisma.$executeRaw`DELETE FROM "preventa_linea" WHERE "preventa_id" = ${id}::uuid`).rejects.toThrow();
    await expect(prisma.$executeRaw`UPDATE "preventa" SET "total_estimado" = 1, "subtotal" = 1, "impuestos" = 0 WHERE "id" = ${id}::uuid`).rejects.toThrow(/Solo cambia el estado/);
  });

  it('se anula con motivo (no la anula otro vendedor) y queda definitiva', async () => {
    const otra = await crearPreventa(vendedor, [{ productoUnidadId: productos[0]?.presentacionId, cantidad: '1' }]);
    expect((await llamar('POST', vendedor2, `/ventas/preventas/${otra.json().id}/anulacion`, { motivo: 'El cliente desistió' })).statusCode).toBe(404);
    expect((await llamar('POST', vendedor, `/ventas/preventas/${otra.json().id}/anulacion`, { motivo: 'no' })).statusCode).toBe(400);
    expect((await llamar('POST', cajero, `/ventas/preventas/${otra.json().id}/anulacion`, { motivo: 'El cliente desistió en la fila' })).statusCode).toBe(204);
    expect((await llamar('POST', vendedor, `/ventas/preventas/${otra.json().id}/anulacion`, { motivo: 'El cliente desistió' })).statusCode).toBe(409);
    const d = (await llamar('GET', vendedor, `/ventas/preventas/${otra.json().id}`)).json();
    expect(d).toMatchObject({ estado: 'ANULADA', anulacion: { motivo: 'El cliente desistió en la fila', por: 'Prueba CAJERO' }, permisos: { anular: false, cobrar: false } });
  });

  it('vence a las 12 horas: se trata como vencida y el servicio la marca', async () => {
    desfase = 13 * HORA;
    // Las sesiones también vencen con el reloj adelantado: se vuelve a entrar
    cajero.cookies = await entrar(cajero.username, `CJ-${s}`);
    vendedor.cookies = await entrar(vendedor.username, `VD-${s}`);
    const d = (await llamar('GET', cajero, `/ventas/preventas/${id}`)).json();
    expect(d).toMatchObject({ estado: 'VENCIDA', permisos: { anular: false, cobrar: false } });
    expect((await llamar('POST', vendedor, `/ventas/preventas/${id}/anulacion`, { motivo: 'Ya no la necesita' })).statusCode).toBe(409);
    expect((await llamar('GET', cajero, `/ventas/preventas?estado=ABIERTAS&q=${ticket}`)).json().elementos).toHaveLength(0);
    expect(await app.get(VencerPreventas).ejecutar()).toBeGreaterThanOrEqual(1);
    expect((await prisma.preventa.findUniqueOrThrow({ where: { id } })).estado).toBe('VENCIDA');
    desfase = 0;
  });
});