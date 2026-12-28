/**
 * E2E · RF-13 · Cotizaciones sobre PostgreSQL y Redis reales: borrador con la liquidación del POS,
 * alcance PROPIO del vendedor, emisión con autorización de descuentos y reserva temporal,
 * inmutabilidad del documento emitido, conversión parcial y total a preventa, vencimiento con
 * recálculo obligatorio, liberación automática de reservas y reporte de conversión.
 */
import { randomUUID } from 'node:crypto';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { contextoDescuentosCotizacion } from '@nohemi/contracts';
import { crearPrismaClient, type PrismaClient } from '@nohemi/db';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/app.setup';
import { RELOJ, type Reloj } from '../src/comun/tiempo/reloj';
import { Argon2Hasher } from '../src/modulos/identidad/infraestructura/argon2.hasher';
import { LiberarReservasVencidas } from '../src/modulos/ventas/aplicacion/liberar-reservas.servicio';

const ORIGEN = { origin: 'http://localhost:3000' };
const CLAVE = 'ClaveDePrueba#2026';
const s = randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();
const HORA = 3_600_000;

/** Reloj controlable: permite vencer cotizaciones y reservas sin esperar. */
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
let contador: Usuario;
let vendedor: Usuario;
let vendedor2: Usuario;
let bodeguero: Usuario;
let sucursalId: string;
let bodegaId: string;
let clienteId: string;
let obraId: string;
let categoriaId: string;
const productos: { id: string; presentacionId: string }[] = [];
const cotizaciones: string[] = [];

async function entrar(username: string): Promise<Cookies> {
  const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', headers: ORIGEN, payload: { username, password: CLAVE } });
  const c = login.cookies.find((x) => x.name === 'nh_sesion');
  if (!c) throw new Error(`Login fallido de ${username}`);
  return { nh_sesion: c.value };
}

async function usuario(rol: string, esSupervisor = false): Promise<Usuario> {
  const username = `cot_${randomUUID().slice(0, 8)}`;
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
  return { id: u.id, username, cookies: await entrar(username) };
}

const llamar = (metodo: 'GET' | 'POST' | 'PUT', u: Usuario, url: string, payload?: object) =>
  app.inject({ method: metodo, url: `/api/v1${url}`, headers: ORIGEN, cookies: u.cookies, ...(payload ? { payload } : {}) });

const saldo = (productoId: string) => prisma.inventarioSaldo.findUniqueOrThrow({ where: { producto_id_bodega_id: { producto_id: productoId, bodega_id: bodegaId } } });

const datos = (lineas: object[], extra: object = {}) => ({
  clienteId,
  direccionId: obraId,
  sucursalId,
  vigenciaDias: 15,
  valorFlete: '50000',
  condiciones: 'Entrega en obra en 48 horas. Descargue por cuenta del cliente.',
  lineas,
  ...extra,
});

async function crearCotizacion(u: Usuario, lineas: object[], extra: object = {}): Promise<string> {
  const r = await llamar('POST', u, '/ventas/cotizaciones', datos(lineas, extra));
  expect(r.statusCode).toBe(201);
  cotizaciones.push(r.json().id);
  return r.json().id;
}

beforeAll(async () => {
  const modulo = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(RELOJ).useValue(reloj).compile();
  app = modulo.createNestApplication<NestFastifyApplication>(new FastifyAdapter({ genReqId: () => randomUUID() }));
  await configurarApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  prisma = crearPrismaClient({ connectionString: process.env.DATABASE_URL as string });
  gerente = await usuario('ADMIN', true);
  contador = await usuario('CONTADOR');
  vendedor = await usuario('VENDEDOR');
  vendedor2 = await usuario('VENDEDOR');
  bodeguero = await usuario('BODEGUERO');

  sucursalId = (await prisma.sucursal.create({ data: { codigo: `Q${s}`, nombre: `Sede cotizaciones ${s}` } })).id;
  bodegaId = (
    await prisma.bodega.create({ data: { sucursal_id: sucursalId, codigo: `Q${s}-M`, nombre: 'Mostrador cotizaciones', tipo: 'MOSTRADOR', permite_facturacion: true } })
  ).id;

  const m = (await llamar('GET', gerente, '/catalogo/maestros')).json() as { unidades: { id: string; codigo: string }[]; impuestos: { id: string; codigo: string }[] };
  const und = m.unidades.find((u) => u.codigo === 'UND')?.id;
  const iva = m.impuestos.find((i) => i.codigo === 'IVA19')?.id;
  categoriaId = (await llamar('POST', gerente, '/catalogo/categorias', { codigo: `Q${s}`, nombre: `Cotizaciones ${s}`, margenMinimoPct: '10' })).json().id;
  const mostrador = (await prisma.listaPrecio.findFirstOrThrow({ where: { es_predeterminada: true } })).id;
  for (const [n, precio] of [
    [1, '29411.764706'],
    [2, '10000'],
  ] as const) {
    const p = await llamar('POST', gerente, '/catalogo/productos', {
      sku: `COT-${s}-${n}`,
      nombre: `Producto cotización ${n} ${s}`,
      categoriaId,
      unidadBaseId: und,
      impuestoId: iva,
      presentaciones: [{ unidadId: und, factor: '1', esCompra: true, esVenta: true, predeterminadaVenta: true, codigos: [] }],
    });
    expect(p.statusCode).toBe(201);
    const presentacionId = (await prisma.productoUnidad.findFirstOrThrow({ where: { producto_id: p.json().id } })).id;
    productos.push({ id: p.json().id, presentacionId });
    expect((await llamar('PUT', gerente, `/ventas/listas/${mostrador}/precios`, { cambios: [{ productoUnidadId: presentacionId, precio }] })).statusCode).toBe(200);
    await prisma.inventarioSaldo.create({ data: { producto_id: p.json().id, bodega_id: bodegaId, fisico: 100, disponible: 100 } });
  }

  const nit = `9${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  clienteId = (await llamar('POST', contador, '/ventas/clientes', { tipoIdentificacion: 'NIT', numeroIdentificacion: nit, razonSocial: `Constructora Cotiza ${s}` })).json().id;
  obraId = (await llamar('POST', contador, `/ventas/clientes/${clienteId}/obras`, { nombreObra: 'Torre Norte', direccion: 'Calle 80 # 20-10' })).json().id;
});

afterAll(async () => {
  // Nada se borra: las cotizaciones abiertas se anulan y lo demás queda inactivo, con saldos en cero
  desfase = 0;
  gerente.cookies = await entrar(gerente.username);
  for (const c of cotizaciones) await llamar('POST', gerente, `/ventas/cotizaciones/${c}/anulacion`, { motivo: 'Cotización de prueba automática' });
  for (const p of productos) {
    await prisma.inventarioSaldo.update({ where: { producto_id_bodega_id: { producto_id: p.id, bodega_id: bodegaId } }, data: { fisico: 0, disponible: 0, reservado: 0 } }).catch(() => undefined);
  }
  await prisma.producto.updateMany({ where: { id: { in: productos.map((p) => p.id) } }, data: { estado: 'INACTIVO' } });
  await prisma.categoria.updateMany({ where: { id: categoriaId }, data: { estado: 'INACTIVO' } });
  await prisma.cliente.updateMany({ where: { id: clienteId }, data: { estado: 'INACTIVO' } });
  await prisma.bodega.updateMany({ where: { id: bodegaId }, data: { estado: 'INACTIVO' } });
  await prisma.sucursal.updateMany({ where: { id: sucursalId }, data: { estado: 'INACTIVO' } });
  await app.close();
  await prisma.$disconnect();
});

describe('Cotizaciones (RF-13)', () => {
  let id: string;

  it('el vendedor arma un borrador con la liquidación del POS; el flete va sin IVA', async () => {
    expect((await llamar('GET', bodeguero, '/ventas/cotizaciones')).statusCode).toBe(403);
    const opciones = (await llamar('GET', vendedor, '/ventas/cotizaciones/opciones')).json();
    expect(opciones).toMatchObject({ vigenciaDias: 15, reservaHorasMax: 48, descuentoLibrePct: '5.00' });
    expect(opciones.sucursales.find((x: { id: string }) => x.id === sucursalId).bodegas).toEqual([{ id: bodegaId, nombre: 'Mostrador cotizaciones', predeterminada: true }]);

    const repetida = await llamar('POST', vendedor, '/ventas/cotizaciones', datos([
      { productoUnidadId: productos[0]?.presentacionId, cantidad: '1' },
      { productoUnidadId: productos[0]?.presentacionId, cantidad: '2' },
    ]));
    expect(repetida.statusCode).toBe(400);

    id = await crearCotizacion(vendedor, [
      { productoUnidadId: productos[0]?.presentacionId, cantidad: '10', descuentoManualPct: '12' },
      { productoUnidadId: productos[1]?.presentacionId, cantidad: '5' },
    ]);
    const d = (await llamar('GET', vendedor, `/ventas/cotizaciones/${id}`)).json();
    expect(d.numero).toMatch(/^COT-\d{6}$/);
    expect(d).toMatchObject({ estado: 'BORRADOR', valorFlete: '50000.00', requiereAutorizacion: true, obra: { nombreObra: 'Torre Norte' } });
    // 10 × 29.411,76 × 0,88 = 258.823,53 + 5 × 10.000 = 50.000 → subtotal 308.823,53; IVA 58.676,47; + flete
    expect(d.subtotal).toBe('308823.53');
    expect(d.impuestos).toBe('58676.47');
    expect(d.total).toBe('417500.00');
    expect(d.lineas[0]).toMatchObject({ descuentoManualPct: '12.00', precioUnitarioConIva: '30800.00', pendienteBase: '10' });
    expect(d.permisos).toEqual({ editar: true, emitir: true, convertir: false, anular: true, duplicar: true, enviar: false });
  });

  it('alcance PROPIO: otro vendedor no la ve; el contador la consulta pero no la edita', async () => {
    expect((await llamar('GET', vendedor2, `/ventas/cotizaciones/${id}`)).statusCode).toBe(404);
    expect((await llamar('GET', vendedor2, '/ventas/cotizaciones?estado=TODAS')).json().elementos.map((x: { id: string }) => x.id)).not.toContain(id);
    expect((await llamar('GET', contador, `/ventas/cotizaciones/${id}`)).statusCode).toBe(200);
    expect((await llamar('PUT', contador, `/ventas/cotizaciones/${id}`, datos([{ productoUnidadId: productos[1]?.presentacionId, cantidad: '1' }]))).statusCode).toBe(403);
    const editada = await llamar('PUT', vendedor, `/ventas/cotizaciones/${id}`, datos([
      { productoUnidadId: productos[0]?.presentacionId, cantidad: '10', descuentoManualPct: '12' },
      { productoUnidadId: productos[1]?.presentacionId, cantidad: '6' },
    ]));
    expect(editada.statusCode).toBe(204);
  });

  it('emite con autorización de supervisor para el descuento y reserva el inventario', async () => {
    const sin = await llamar('POST', vendedor, `/ventas/cotizaciones/${id}/emision`, { reservaHoras: 24 });
    expect(sin.statusCode).toBe(428);
    expect(sin.json().codigo).toBe('REQUIERE_APROBACION');
    expect((await llamar('POST', vendedor, `/ventas/cotizaciones/${id}/emision`, { reservaHoras: 49 })).statusCode).toBe(400);

    const d = (await llamar('GET', vendedor, `/ventas/cotizaciones/${id}`)).json();
    const contexto = contextoDescuentosCotizacion(id, d.lineas);
    const otro = await llamar('POST', vendedor, '/autorizaciones', {
      accion: 'venta:descuento_extra', recursoTipo: 'cotizacion', recursoId: id, contexto: { ...contexto, descuentos: [] },
      motivo: 'Cliente frecuente', supervisor: gerente.username, metodo: 'CLAVE', credencial: CLAVE,
    });
    expect((await llamar('POST', vendedor, `/ventas/cotizaciones/${id}/emision`, { reservaHoras: 24, aprobacionId: otro.json().id })).statusCode).toBe(409);

    const a = await llamar('POST', vendedor, '/autorizaciones', {
      accion: 'venta:descuento_extra', recursoTipo: 'cotizacion', recursoId: id, contexto, motivo: 'Cliente frecuente', supervisor: gerente.username, metodo: 'CLAVE', credencial: CLAVE,
    });
    expect(a.statusCode).toBe(201);
    const r = await llamar('POST', vendedor, `/ventas/cotizaciones/${id}/emision`, { reservaHoras: 24, aprobacionId: a.json().id });
    expect(r.statusCode).toBe(200);
    expect(r.json().reservaHasta).not.toBeNull();

    const e = (await llamar('GET', vendedor, `/ventas/cotizaciones/${id}`)).json();
    expect(e).toMatchObject({ estado: 'EMITIDA', reservaVigente: true, aprobacion: { aprobador: 'Prueba ADMIN' }, requiereAutorizacion: false });
    expect(e.permisos).toEqual({ editar: false, emitir: false, convertir: true, anular: false, duplicar: true, enviar: true });
    expect((await saldo(productos[0]?.id as string)).disponible.toString()).toBe('90');
    expect((await saldo(productos[0]?.id as string)).reservado.toString()).toBe('10');
    expect((await saldo(productos[1]?.id as string)).reservado.toString()).toBe('6');
  });

  it('emitida es inalterable: ni la API ni la base de datos cambian su contenido', async () => {
    const r = await llamar('PUT', vendedor, `/ventas/cotizaciones/${id}`, datos([{ productoUnidadId: productos[1]?.presentacionId, cantidad: '1' }]));
    expect(r.statusCode).toBe(409);
    await expect(prisma.$executeRaw`UPDATE "cotizacion_linea" SET "precio_unitario" = 1 WHERE "cotizacion_id" = ${id}::uuid`).rejects.toThrow(/inalterables/);
    await expect(prisma.$executeRaw`UPDATE "cotizacion" SET "valor_flete" = 0 WHERE "id" = ${id}::uuid`).rejects.toThrow(/inalterable/);
    expect((await llamar('POST', vendedor, `/ventas/cotizaciones/${id}/envios`, { canal: 'WHATSAPP', destino: '3001234567' })).statusCode).toBe(204);
    const lista = (await llamar('GET', vendedor, `/ventas/cotizaciones?estado=ABIERTAS&q=${encodeURIComponent(`cotiza ${s}`)}`)).json();
    expect(lista.elementos[0]).toMatchObject({ id, estado: 'EMITIDA', reservada: true, obra: 'Torre Norte', convertidoPct: 0 });
  });

  it('convierte en parte y luego el resto a preventa; la reserva de lo convertido vuelve al disponible', async () => {
    const vista = (await llamar('GET', vendedor, `/ventas/cotizaciones/${id}/conversion`)).json();
    expect(vista.vencida).toBe(false);
    const [l1, l2] = vista.lineas as { lineaId: string; pendiente: string; disponibleBase: string; precioVigenteConIva: string | null }[];
    expect(l1).toMatchObject({ pendiente: '10', disponibleBase: '100', precioVigenteConIva: null });

    expect((await llamar('POST', vendedor, `/ventas/cotizaciones/${id}/conversion`, { lineas: [{ lineaId: l1?.lineaId, cantidad: '11' }] })).statusCode).toBe(400);
    expect((await llamar('POST', vendedor2, `/ventas/cotizaciones/${id}/conversion`, { lineas: [{ lineaId: l1?.lineaId, cantidad: '1' }] })).statusCode).toBe(404);

    const p1 = await llamar('POST', vendedor, `/ventas/cotizaciones/${id}/conversion`, { lineas: [{ lineaId: l1?.lineaId, cantidad: '4' }] });
    expect(p1.statusCode).toBe(201);
    expect(p1.json().codigoTicket).toMatch(/^PV\d{8}$/);
    expect(p1.json()).toMatchObject({ total: '123200.00', recalculada: false });
    expect((await saldo(productos[0]?.id as string)).reservado.toString()).toBe('6');
    expect((await saldo(productos[0]?.id as string)).disponible.toString()).toBe('94');
    const parcial = (await llamar('GET', vendedor, `/ventas/cotizaciones/${id}`)).json();
    expect(parcial.estado).toBe('CONVERTIDA_PARCIAL');
    expect(parcial.preventas).toEqual([expect.objectContaining({ codigoTicket: p1.json().codigoTicket, estado: 'ABIERTA', factura: null })]);
    const preventa = await prisma.preventa.findUniqueOrThrow({ where: { id: p1.json().id }, include: { preventa_lineas: true } });
    expect(preventa).toMatchObject({ sucursal_id: sucursalId, cotizacion_id: id, cliente_id: clienteId, terminal_id: null });
    expect(preventa.preventa_lineas[0]?.bodega_id).toBe(bodegaId);

    const p2 = await llamar('POST', vendedor, `/ventas/cotizaciones/${id}/conversion`, {
      lineas: [
        { lineaId: l1?.lineaId, cantidad: '6' },
        { lineaId: l2?.lineaId, cantidad: l2?.pendiente },
      ],
    });
    expect(p2.statusCode).toBe(201);
    const total = (await llamar('GET', vendedor, `/ventas/cotizaciones/${id}`)).json();
    expect(total).toMatchObject({ estado: 'CONVERTIDA', reservaVigente: false });
    expect(total.lineas.map((l: { pendienteBase: string; cantidadReservadaBase: string }) => [l.pendienteBase, l.cantidadReservadaBase])).toEqual([
      ['0', '0'],
      ['0', '0'],
    ]);
    expect((await saldo(productos[0]?.id as string)).disponible.toString()).toBe('100');
    expect((await saldo(productos[1]?.id as string)).reservado.toString()).toBe('0');
    expect((await llamar('POST', vendedor, `/ventas/cotizaciones/${id}/conversion`, { lineas: [{ lineaId: l1?.lineaId, cantidad: '1' }] })).statusCode).toBe(409);
    expect((await llamar('POST', gerente, `/ventas/cotizaciones/${id}/anulacion`, { motivo: 'Ya no se puede anular' })).statusCode).toBe(409);
  });

  it('la reserva vencida se libera sola; anular devuelve lo reservado; el vendedor no anula emitidas', async () => {
    const otra = await crearCotizacion(vendedor, [{ productoUnidadId: productos[1]?.presentacionId, cantidad: '20' }]);
    expect((await llamar('POST', vendedor, `/ventas/cotizaciones/${otra}/emision`, { reservaHoras: 1 })).statusCode).toBe(200);
    expect((await saldo(productos[1]?.id as string)).reservado.toString()).toBe('20');
    desfase = 2 * HORA;
    expect(await app.get(LiberarReservasVencidas).ejecutar()).toBeGreaterThanOrEqual(1);
    expect((await saldo(productos[1]?.id as string)).reservado.toString()).toBe('0');
    desfase = 0;

    const tercera = await crearCotizacion(vendedor, [{ productoUnidadId: productos[1]?.presentacionId, cantidad: '101' }]);
    const sinStock = await llamar('POST', vendedor, `/ventas/cotizaciones/${tercera}/emision`, { reservaHoras: 8 });
    expect(sinStock.statusCode).toBe(409);
    expect(sinStock.json().codigo).toBe('STOCK_INSUFICIENTE');
    expect((await llamar('GET', vendedor, `/ventas/cotizaciones/${tercera}`)).json().estado).toBe('BORRADOR');
    expect((await llamar('POST', vendedor, `/ventas/cotizaciones/${tercera}/emision`, { reservaHoras: 0 })).statusCode).toBe(200);

    const cuarta = await crearCotizacion(vendedor, [{ productoUnidadId: productos[0]?.presentacionId, cantidad: '7' }]);
    expect((await llamar('POST', vendedor, `/ventas/cotizaciones/${cuarta}/emision`, { reservaHoras: 48 })).statusCode).toBe(200);
    expect((await llamar('POST', vendedor, `/ventas/cotizaciones/${cuarta}/anulacion`, { motivo: 'El cliente desistió de la compra' })).statusCode).toBe(409);
    expect((await llamar('POST', gerente, `/ventas/cotizaciones/${cuarta}/anulacion`, { motivo: 'El cliente desistió de la compra' })).statusCode).toBe(204);
    expect((await saldo(productos[0]?.id as string)).disponible.toString()).toBe('100');
    expect((await llamar('GET', gerente, `/ventas/cotizaciones/${cuarta}`)).json()).toMatchObject({ estado: 'ANULADA', anulacion: { motivo: 'El cliente desistió de la compra' } });

    const borrador = await crearCotizacion(vendedor, [{ productoUnidadId: productos[0]?.presentacionId, cantidad: '1' }]);
    expect((await llamar('POST', vendedor, `/ventas/cotizaciones/${borrador}/anulacion`, { motivo: 'Borrador de prueba descartado' })).statusCode).toBe(204);
  });

  it('vencida: obliga a recalcular con los precios de hoy antes de convertir; duplicar la renueva', async () => {
    const vieja = await crearCotizacion(vendedor, [{ productoUnidadId: productos[1]?.presentacionId, cantidad: '3' }], { vigenciaDias: 1 });
    expect((await llamar('POST', vendedor, `/ventas/cotizaciones/${vieja}/emision`, {})).statusCode).toBe(200);
    const presentacion = productos[1]?.presentacionId as string;
    const mostrador = (await prisma.listaPrecio.findFirstOrThrow({ where: { es_predeterminada: true } })).id;
    expect((await llamar('PUT', gerente, `/ventas/listas/${mostrador}/precios`, { cambios: [{ productoUnidadId: presentacion, precio: '12000' }] })).statusCode).toBe(200);

    desfase = 3 * 24 * HORA;
    vendedor.cookies = await entrar(vendedor.username);
    const d = (await llamar('GET', vendedor, `/ventas/cotizaciones/${vieja}`)).json();
    expect(d.estado).toBe('VENCIDA');
    expect(d.permisos.convertir).toBe(true);
    const vista = (await llamar('GET', vendedor, `/ventas/cotizaciones/${vieja}/conversion`)).json();
    expect(vista).toMatchObject({ vencida: true });
    expect(vista.lineas[0]).toMatchObject({ precioCotizadoConIva: '11900.00', precioVigenteConIva: '14280.00' });
    const linea = vista.lineas[0].lineaId;
    const sinRecalcular = await llamar('POST', vendedor, `/ventas/cotizaciones/${vieja}/conversion`, { lineas: [{ lineaId: linea, cantidad: '3' }] });
    expect(sinRecalcular.statusCode).toBe(400);
    expect(sinRecalcular.json().mensaje).toContain('recalcule');
    const r = await llamar('POST', vendedor, `/ventas/cotizaciones/${vieja}/conversion`, { lineas: [{ lineaId: linea, cantidad: '3' }], recalcular: true });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ total: '42840.00', recalculada: true });

    const dup = await llamar('POST', vendedor, `/ventas/cotizaciones/${vieja}/duplicado`);
    expect(dup.statusCode).toBe(201);
    cotizaciones.push(dup.json().id);
    const nueva = (await llamar('GET', vendedor, `/ventas/cotizaciones/${dup.json().id}`)).json();
    expect(nueva).toMatchObject({ estado: 'BORRADOR', vigenciaDias: 15 });
    expect(nueva.lineas[0].precioUnitarioConIva).toBe('14280.00');
    desfase = 0;
    vendedor.cookies = await entrar(vendedor.username);
  });

  it('reporte de tasa de conversión por vendedor (el vendedor ve solo su fila)', async () => {
    const hoy = new Date().toISOString().slice(0, 10);
    const desde = new Date(Date.now() - 2 * 24 * HORA).toISOString().slice(0, 10);
    const hasta = new Date(Date.now() + 2 * 24 * HORA).toISOString().slice(0, 10);
    const propio = (await llamar('GET', vendedor, `/ventas/cotizaciones/reporte-conversion?desde=${desde}&hasta=${hasta}`)).json();
    expect(propio.filas).toHaveLength(1);
    expect(propio.filas[0]).toMatchObject({ vendedor: { id: vendedor.id }, emitidas: 5, convertidas: 2, parciales: 0, vencidas: 0, anuladas: 1 });
    expect(propio.filas[0].tasaPct).toBe('50.0');
    const global = (await llamar('GET', contador, `/ventas/cotizaciones/reporte-conversion?desde=${desde}&hasta=${hasta}`)).json();
    expect(global.filas.map((f: { vendedor: { id: string } }) => f.vendedor.id)).toContain(vendedor.id);
    expect((await llamar('GET', contador, `/ventas/cotizaciones/reporte-conversion?desde=${hoy}&hasta=${desde}`)).statusCode).toBe(400);
  });
});