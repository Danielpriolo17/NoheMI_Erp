/**
 * E2E · RF-16 rutas de reparto sobre PostgreSQL y Redis reales: zonas y vehículos; domicilios
 * alistados por despachar con su peso y volumen desde el maestro; la planilla nunca supera la
 * capacidad del vehículo (ni en la aplicación ni en la base de datos); el cargue ocupa vehículo y
 * conductor e imprime el QR de cada entrega; portería libera cada domicilio una sola vez y, con el
 * último, la ruta queda en camino. Una ruta se devuelve a planeación o se anula solo si nada salió.
 */
import { randomUUID } from 'node:crypto';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { contextoAperturaTurno } from '@nohemi/contracts';
import { crearPrismaClient, type PrismaClient } from '@nohemi/db';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/app.setup';
import { Argon2Hasher } from '../src/modulos/identidad/infraestructura/argon2.hasher';

const ORIGEN = { origin: 'http://localhost:3000' };
const CLAVE = 'ClaveDePrueba#2026';
const s = randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();
const LETRAS = 'ABCDEFGHJKLMNPRSTUVWXYZ';
const placa = () => `${Array.from({ length: 3 }, () => LETRAS[Math.floor(Math.random() * LETRAS.length)]).join('')}${String(Math.floor(Math.random() * 1000)).padStart(3, '0')}`;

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
let portero: Usuario;
let despachador: Usuario;
let conductor: Usuario;
let conductor2: Usuario;
let vendedor: Usuario;
let sucursalId: string;
let mostradorId: string;
let terminalId: string;
let categoriaId: string;
let clienteId: string;
let obraNorteId: string;
let obraSinZonaId: string;
let zonaNorteId: string;
let transportadorId: string;
const vehiculos: Record<'pequeno' | 'grande' | 'tercero', { id: string; placa: string }> = {} as never;
const p: Record<'cemento' | 'varilla', { id: string; presentacionId: string; sku: string }> = {} as never;
/** Entregas listas: A cemento 20 (1.000 kg), B varilla 10 sin zona (75 kg), C cemento 70 (3.500 kg). */
const e: Record<'A' | 'B' | 'C', { salidaId: string; facturaId: string }> = {} as never;

async function entrar(username: string, terminal?: string): Promise<Cookies> {
  const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', headers: ORIGEN, payload: { username, password: CLAVE, ...(terminal ? { terminal } : {}) } });
  const c = login.cookies.find((x) => x.name === 'nh_sesion');
  if (!c) throw new Error(`Login fallido de ${username}: ${login.body}`);
  return { nh_sesion: c.value };
}

async function usuario(rol: string, esSupervisor = false, terminal?: string): Promise<Usuario> {
  const username = `des_${randomUUID().slice(0, 8)}`;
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

const hoy = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());
const efectivo = (valor: string) => ({ medio: 'EFECTIVO', valor, recibido: valor });

/** Cobra un domicilio y lo deja alistado: devuelve la orden de salida lista para despachar. */
async function domicilio(k: keyof typeof p, cantidad: string, direccionId: string, valor: string) {
  const f = await llamar('POST', cajero, '/caja/cobros', {
    operacionId: randomUUID(), tipoDocumento: 'POS', modalidad: 'DOMICILIO', clienteId, direccionId,
    lineas: [{ productoUnidadId: p[k].presentacionId, cantidad }], pagos: [efectivo(valor)],
  });
  expect(f.statusCode).toBe(201);
  const ordenId = (await prisma.ordenAlistamiento.findFirstOrThrow({ where: { factura_id: f.json().id } })).id;
  expect((await llamar('POST', bodeguero, `/entregas/alistamiento/${ordenId}/tomar`)).statusCode).toBe(204);
  const d = (await llamar('GET', bodeguero, `/entregas/alistamiento/${ordenId}`)).json();
  const c = await llamar('POST', bodeguero, `/entregas/alistamiento/${ordenId}/finalizar`, { lineas: d.lineasDetalle.map((l: { id: string; cantidadBase: string }) => ({ lineaId: l.id, alistada: l.cantidadBase })) });
  expect(c.json()).toMatchObject({ estado: 'ALISTADA', esperaDespacho: true });
  return { salidaId: c.json().salida.id as string, facturaId: f.json().id as string };
}

const nuevaRuta = (salidaIds: string[], vehiculo: keyof typeof vehiculos = 'pequeno', extra: object = {}) =>
  llamar('POST', despachador, '/despachos/rutas', { sucursalId, fecha: hoy(), zonaId: zonaNorteId, vehiculoId: vehiculos[vehiculo].id, conductorId: conductor.id, salidaIds, ...extra });

beforeAll(async () => {
  const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = modulo.createNestApplication<NestFastifyApplication>(new FastifyAdapter({ genReqId: () => randomUUID() }));
  await configurarApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  prisma = crearPrismaClient({ connectionString: process.env.DATABASE_URL as string });

  sucursalId = (await prisma.sucursal.create({ data: { codigo: `D${s}`, nombre: `Sede despachos ${s}` } })).id;
  mostradorId = (await prisma.bodega.create({ data: { sucursal_id: sucursalId, codigo: `D${s}-M`, nombre: 'Patio despachos', tipo: 'MOSTRADOR', permite_facturacion: true, permite_despacho: true } })).id;
  terminalId = (await prisma.terminal.create({ data: { codigo: `DA-${s}`, nombre: 'POS despachos', tipo: 'POS', sucursal_id: sucursalId, bodega_descarga_id: mostradorId } })).id;
  await prisma.consecutivo.create({ data: { tipo_documento: 'TIRILLA_POS', prefijo: `D${s}`, terminal_id: terminalId, rango_desde: 1, rango_hasta: 5000, siguiente: 1 } });

  gerente = await usuario('ADMIN', true);
  cajero = await usuario('CAJERO', false, `DA-${s}`);
  bodeguero = await usuario('BODEGUERO');
  portero = await usuario('PORTERO');
  despachador = await usuario('DESPACHADOR');
  conductor = await usuario('CONDUCTOR');
  conductor2 = await usuario('CONDUCTOR');
  vendedor = await usuario('VENDEDOR');

  const m = (await llamar('GET', gerente, '/catalogo/maestros')).json() as { unidades: { id: string; codigo: string }[]; impuestos: { id: string; codigo: string }[] };
  const und = m.unidades.find((u) => u.codigo === 'UND')?.id;
  const iva = m.impuestos.find((i) => i.codigo === 'IVA19')?.id;
  categoriaId = (await llamar('POST', gerente, '/catalogo/categorias', { codigo: `D${s}`, nombre: `Despachos ${s}`, margenMinimoPct: '10' })).json().id;
  const lista = (await prisma.listaPrecio.findFirstOrThrow({ where: { es_predeterminada: true } })).id;
  // Cemento 50 kg · 0,036 m³; varilla 7,5 kg · 0,004 m³. Precios sin IVA: $25.210,084034 → $30.000 y $8.403,361345 → $10.000
  for (const [k, precio, peso, volumen] of [
    ['cemento', '25210.084034', '50', '0.036'],
    ['varilla', '8403.361345', '7.5', '0.004'],
  ] as const) {
    const sku = `DES-${s}-${k.toUpperCase()}`;
    const r = await llamar('POST', gerente, '/catalogo/productos', {
      sku, nombre: `Producto ${k} ${s}`, categoriaId, unidadBaseId: und, impuestoId: iva, pesoKgBase: peso, volumenM3Base: volumen,
      presentaciones: [{ unidadId: und, factor: '1', esCompra: true, esVenta: true, predeterminadaVenta: true, codigos: [] }],
    });
    expect(r.statusCode).toBe(201);
    const presentacionId = (await prisma.productoUnidad.findFirstOrThrow({ where: { producto_id: r.json().id } })).id;
    p[k] = { id: r.json().id, presentacionId, sku };
    expect((await llamar('PUT', gerente, `/ventas/listas/${lista}/precios`, { cambios: [{ productoUnidadId: presentacionId, precio }] })).statusCode).toBe(200);
    await prisma.producto.update({ where: { id: r.json().id }, data: { cpp: 5000 } });
    await prisma.inventarioSaldo.create({ data: { producto_id: r.json().id, bodega_id: mostradorId, fisico: 500, disponible: 500 } });
  }

  const nit = () => `9${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  clienteId = (await llamar('POST', gerente, '/ventas/clientes', { tipoIdentificacion: 'NIT', numeroIdentificacion: nit(), razonSocial: `Constructora despachos ${s}` })).json().id;
  const t = await prisma.tercero.create({ data: { tipo_identificacion: 'NIT', numero_identificacion: nit(), dv: '7', razon_social: `Transportes Prueba ${s} SAS`, creado_por_id: gerente.id } });
  await prisma.proveedor.create({ data: { tercero_id: t.id, creado_por_id: gerente.id } });
  transportadorId = t.id;

  const base = (await llamar('POST', cajero, '/autorizaciones', {
    accion: 'caja:entregar_base', contexto: contextoAperturaTurno(terminalId, '100000'), motivo: 'Prueba automática', supervisor: gerente.username, metodo: 'CLAVE', credencial: CLAVE,
    recursoTipo: 'terminal', recursoId: terminalId,
  })).json().id;
  expect((await llamar('POST', cajero, '/caja/turno', { baseInicial: '100000', aprobacionId: base })).statusCode).toBe(201);
});

afterAll(async () => {
  await prisma.inventarioSaldo.updateMany({ where: { producto_id: { in: Object.values(p).map((x) => x.id) } }, data: { fisico: 0, disponible: 0, reservado: 0, custodia: 0 } }).catch(() => undefined);
  await prisma.producto.updateMany({ where: { id: { in: Object.values(p).map((x) => x.id) } }, data: { estado: 'INACTIVO' } });
  await prisma.categoria.updateMany({ where: { id: categoriaId }, data: { estado: 'INACTIVO' } });
  await prisma.cliente.updateMany({ where: { id: clienteId }, data: { estado: 'INACTIVO' } });
  await prisma.proveedor.updateMany({ where: { tercero_id: transportadorId }, data: { estado: 'INACTIVO' } });
  await prisma.vehiculo.updateMany({ where: { id: { in: Object.values(vehiculos).map((v) => v.id) } }, data: { estado: 'INACTIVO' } });
  await prisma.zona.updateMany({ where: { sucursal_id: sucursalId }, data: { estado: 'INACTIVO' } });
  await prisma.consecutivo.updateMany({ where: { terminal_id: terminalId }, data: { estado: 'INACTIVO' } });
  await prisma.terminal.updateMany({ where: { sucursal_id: sucursalId }, data: { estado: 'INACTIVO' } });
  await prisma.bodega.updateMany({ where: { sucursal_id: sucursalId }, data: { estado: 'INACTIVO' } });
  await prisma.sucursal.updateMany({ where: { id: sucursalId }, data: { estado: 'INACTIVO' } });
  await app.close();
  await prisma.$disconnect();
});

describe('Zonas y vehículos (RF-16)', () => {
  it('zonas por sede con su tarifa de flete, sin códigos repetidos', async () => {
    const z = await llamar('POST', despachador, '/despachos/zonas', { codigo: `n-${s}`, nombre: 'Norte de la ciudad', sucursalId, tarifaFleteBase: '85000' });
    expect(z.statusCode).toBe(201);
    expect(z.json()).toMatchObject({ codigo: `N-${s}`, tarifaFleteBase: '85000.00', estado: 'ACTIVO', sucursal: { id: sucursalId } });
    zonaNorteId = z.json().id;
    const repetida = await llamar('POST', despachador, '/despachos/zonas', { codigo: `N-${s}`, nombre: 'Otra', sucursalId, tarifaFleteBase: '1' });
    expect(repetida.statusCode).toBe(409);
    expect(repetida.json()).toMatchObject({ codigo: 'DUPLICADO', mensaje: 'Ya existe una zona con ese código' });
    expect((await llamar('POST', vendedor, '/despachos/zonas', { codigo: `X-${s}`, nombre: 'Sin permiso', sucursalId, tarifaFleteBase: '1' })).statusCode).toBe(403);
    const editada = await llamar('PUT', despachador, `/despachos/zonas/${zonaNorteId}`, { codigo: `N-${s}`, nombre: 'Norte', sucursalId, tarifaFleteBase: '90000.50' });
    expect(editada.json()).toMatchObject({ nombre: 'Norte', tarifaFleteBase: '90000.50' });
    obraNorteId = (await llamar('POST', gerente, `/ventas/clientes/${clienteId}/obras`, { nombreObra: 'Torre Norte', direccion: 'Calle 170 # 8-20', ciudad: 'Bogotá', zonaId: zonaNorteId, contacto: 'Ing. Rocío Díaz', telefono: '3001234567' })).json().id;
    obraSinZonaId = (await llamar('POST', gerente, `/ventas/clientes/${clienteId}/obras`, { nombreObra: 'Casa campestre', direccion: 'Vereda El Salitre km 3', ciudad: 'La Calera' })).json().id;
  });

  it('vehículos propios o tercerizados con placa colombiana y capacidad', async () => {
    const pequeno = await llamar('POST', despachador, '/despachos/vehiculos', { placa: placa().toLowerCase().replace(/(\d)/, '-$1'), descripcion: 'NHR 1,5 t', tipo: 'PROPIO', capacidadKg: '1500', capacidadM3: '10' });
    expect(pequeno.statusCode).toBe(201);
    expect(pequeno.json()).toMatchObject({ tipo: 'PROPIO', capacidadKg: '1500.00', capacidadM3: '10.000', transportador: null, enUso: null });
    expect(pequeno.json().placa).toMatch(/^[A-Z]{3}\d{3}$/);
    vehiculos.pequeno = { id: pequeno.json().id, placa: pequeno.json().placa };
    const grande = await llamar('POST', despachador, '/despachos/vehiculos', { placa: placa(), descripcion: 'Turbo 5 t', tipo: 'PROPIO', capacidadKg: '5000', capacidadM3: '20' });
    vehiculos.grande = { id: grande.json().id, placa: grande.json().placa };

    expect((await llamar('POST', despachador, '/despachos/vehiculos', { placa: 'AB1234', tipo: 'PROPIO', capacidadKg: '1', capacidadM3: '1' })).statusCode).toBe(400);
    expect((await llamar('POST', despachador, '/despachos/vehiculos', { placa: placa(), tipo: 'PROPIO', capacidadKg: '0', capacidadM3: '1' })).statusCode).toBe(400);
    const sinTransportador = await llamar('POST', despachador, '/despachos/vehiculos', { placa: placa(), tipo: 'TERCERO', capacidadKg: '8000', capacidadM3: '30' });
    expect(sinTransportador.statusCode).toBe(400);
    const noProveedor = await llamar('POST', despachador, '/despachos/vehiculos', { placa: placa(), tipo: 'TERCERO', capacidadKg: '8000', capacidadM3: '30', transportadorId: randomUUID() });
    expect(noProveedor.json()).toMatchObject({ codigo: 'VALIDACION', mensaje: 'El transportador debe ser un proveedor activo' });
    const tercero = await llamar('POST', despachador, '/despachos/vehiculos', { placa: placa(), tipo: 'TERCERO', capacidadKg: '8000', capacidadM3: '30', transportadorId });
    expect(tercero.json()).toMatchObject({ tipo: 'TERCERO', transportador: { id: transportadorId, razonSocial: `Transportes Prueba ${s} SAS` } });
    vehiculos.tercero = { id: tercero.json().id, placa: tercero.json().placa };
    const repetida = await llamar('POST', despachador, '/despachos/vehiculos', { placa: vehiculos.grande.placa, tipo: 'PROPIO', capacidadKg: '1', capacidadM3: '1' });
    expect(repetida.json()).toMatchObject({ codigo: 'DUPLICADO' });

    const o = (await llamar('GET', despachador, '/despachos/opciones')).json();
    expect(o.zonas.some((z: { id: string }) => z.id === zonaNorteId)).toBe(true);
    expect(o.vehiculos.map((v: { id: string }) => v.id)).toEqual(expect.arrayContaining(Object.values(vehiculos).map((v) => v.id)));
    expect(o.conductores).toEqual(expect.arrayContaining([{ id: conductor.id, nombre: 'Prueba CONDUCTOR', enRuta: null }]));
    expect(o.conductores.some((c: { id: string }) => c.id === vendedor.id)).toBe(false);
    expect(o.transportadores.some((t: { id: string }) => t.id === transportadorId)).toBe(true);
  });
});

describe('Domicilios por despachar y planillas de ruta (RF-16)', () => {
  it('lo que está en bodega y lo alistado, con su peso y volumen desde el maestro', async () => {
    const f = await llamar('POST', cajero, '/caja/cobros', {
      operacionId: randomUUID(), tipoDocumento: 'POS', modalidad: 'DOMICILIO', clienteId, direccionId: obraNorteId,
      lineas: [{ productoUnidadId: p.cemento.presentacionId, cantidad: '20' }], pagos: [efectivo('600000')],
    });
    const orden = await prisma.ordenAlistamiento.findFirstOrThrow({ where: { factura_id: f.json().id } });
    const antes = (await llamar('GET', despachador, `/despachos/pendientes?sucursalId=${sucursalId}`)).json();
    expect(antes.enBodega).toEqual([expect.objectContaining({ alistamientoId: orden.id, estado: 'PENDIENTE', zona: { id: zonaNorteId, nombre: 'Norte' }, obra: 'Torre Norte' })]);
    expect(antes.listas).toEqual([]);
    expect((await llamar('GET', bodeguero, '/despachos/pendientes')).statusCode).toBe(403);

    e.A = await domicilio('cemento', '20', obraNorteId, '600000');
    // La primera venta también se alista: es otra entrega
    expect((await llamar('POST', bodeguero, `/entregas/alistamiento/${orden.id}/tomar`)).statusCode).toBe(204);
    const d = (await llamar('GET', bodeguero, `/entregas/alistamiento/${orden.id}`)).json();
    await llamar('POST', bodeguero, `/entregas/alistamiento/${orden.id}/finalizar`, { lineas: [{ lineaId: d.lineasDetalle[0].id, alistada: '20' }] });

    e.B = await domicilio('varilla', '10', obraSinZonaId, '100000');
    e.C = await domicilio('cemento', '70', obraNorteId, '2100000');
    const listas = (await llamar('GET', despachador, `/despachos/pendientes?sucursalId=${sucursalId}`)).json().listas;
    expect(listas).toHaveLength(4);
    expect(listas.find((x: { salidaId: string }) => x.salidaId === e.A.salidaId)).toMatchObject({
      pesoKg: '1000.00', volumenM3: '0.720', sinMedidas: false, lineas: 1, zona: { nombre: 'Norte' },
      direccion: { obra: 'Torre Norte', direccion: 'Calle 170 # 8-20', contacto: 'Ing. Rocío Díaz', telefono: '3001234567' },
    });
    const sinZona = (await llamar('GET', despachador, `/despachos/pendientes?sucursalId=${sucursalId}&zonaId=SIN_ZONA`)).json().listas;
    expect(sinZona).toEqual([expect.objectContaining({ salidaId: e.B.salidaId, pesoKg: '75.00', volumenM3: '0.040', zona: null })]);
  });

  it('un domicilio alistado antes de existir las rutas recibe su orden de salida', async () => {
    const f = await llamar('POST', cajero, '/caja/cobros', {
      operacionId: randomUUID(), tipoDocumento: 'POS', modalidad: 'DOMICILIO', clienteId, direccionId: obraSinZonaId,
      lineas: [{ productoUnidadId: p.varilla.presentacionId, cantidad: '4' }], pagos: [efectivo('40000.01')],
    });
    expect(f.statusCode).toBe(201);
    // Como quedó en el hito 3.4: alistada sin orden de salida
    const o = await prisma.ordenAlistamiento.findFirstOrThrow({ where: { factura_id: f.json().id } });
    await prisma.$executeRaw`UPDATE "orden_alistamiento" SET "estado" = 'EN_ALISTAMIENTO', "asignado_a_id" = ${bodeguero.id}::uuid, "iniciado_en" = now() WHERE "id" = ${o.id}::uuid`;
    await prisma.$executeRaw`UPDATE "orden_alistamiento_linea" SET "cantidad_alistada_base" = "cantidad_base" WHERE "orden_id" = ${o.id}::uuid`;
    await prisma.$executeRaw`UPDATE "orden_alistamiento" SET "estado" = 'ALISTADA', "finalizado_en" = now() WHERE "id" = ${o.id}::uuid`;
    const listas = (await llamar('GET', despachador, `/despachos/pendientes?zonaId=SIN_ZONA&sucursalId=${sucursalId}`)).json().listas;
    const nueva = listas.find((x: { factura: { id: string } }) => x.factura.id === f.json().id);
    expect(nueva).toMatchObject({ estado: 'CARGADO', pesoKg: '30.00', direccion: { obra: 'Casa campestre' } });
    expect(await prisma.ordenSalida.count({ where: { orden_alistamiento_id: o.id } })).toBe(1);
    // No se duplica en la siguiente consulta
    await llamar('GET', despachador, '/despachos/pendientes');
    expect(await prisma.ordenSalida.count({ where: { orden_alistamiento_id: o.id } })).toBe(1);
  });

  let rutaId: string;
  it('la planilla no supera la capacidad del vehículo y cada entrega va en una sola ruta', async () => {
    const pesada = await nuevaRuta([e.A.salidaId, e.C.salidaId]);
    expect(pesada.statusCode).toBe(409);
    expect(pesada.json()).toMatchObject({ codigo: 'CAPACIDAD_EXCEDIDA', mensaje: `La carga (4.500,00 kg · 3,240 m³) supera la capacidad de ${vehiculos.pequeno.placa} (1.500,00 kg · 10,000 m³)` });
    expect((await nuevaRuta([e.A.salidaId], 'pequeno', { fecha: '2020-01-01' })).json()).toMatchObject({ codigo: 'VALIDACION', detalle: { campo: 'fecha' } });
    expect((await nuevaRuta([e.A.salidaId], 'pequeno', { conductorId: vendedor.id })).json()).toMatchObject({ detalle: { campo: 'conductorId' } });
    expect((await llamar('POST', vendedor, '/despachos/rutas', { sucursalId, fecha: hoy(), vehiculoId: vehiculos.pequeno.id, conductorId: conductor.id, salidaIds: [e.A.salidaId] })).statusCode).toBe(403);

    const r = await nuevaRuta([e.A.salidaId, e.B.salidaId], 'pequeno', { observaciones: 'Entrar por la portería de la calle 170' });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({
      numero: expect.stringMatching(/^RT-\d{6}$/), estado: 'PLANEADA', entregas: 2, validadas: 0, pesoKg: '1075.00', volumenM3: '0.760',
      vehiculo: { placa: vehiculos.pequeno.placa }, conductor: { id: conductor.id }, zona: { id: zonaNorteId }, creadaPor: 'Prueba DESPACHADOR',
      permisos: { editar: true, cargar: true, volverAPlanear: false, anular: true },
    });
    rutaId = r.json().id;
    const otra = await nuevaRuta([e.A.salidaId], 'grande');
    expect(otra.json()).toMatchObject({ codigo: 'TRANSICION_INVALIDA', mensaje: expect.stringMatching(/ya no está disponible/) });

    // Cambiar: la varilla sale; el cemento grande no cabe en el pequeño, sí en el grande
    const datos = { fecha: hoy(), zonaId: zonaNorteId, conductorId: conductor.id, observaciones: null };
    expect((await llamar('PUT', despachador, `/despachos/rutas/${rutaId}`, { ...datos, vehiculoId: vehiculos.pequeno.id, salidaIds: [e.A.salidaId, e.C.salidaId] })).json()).toMatchObject({ codigo: 'CAPACIDAD_EXCEDIDA' });
    const cambiada = await llamar('PUT', despachador, `/despachos/rutas/${rutaId}`, { ...datos, vehiculoId: vehiculos.grande.id, salidaIds: [e.A.salidaId, e.C.salidaId] });
    expect(cambiada.statusCode).toBe(200);
    expect(cambiada.json()).toMatchObject({ entregas: 2, pesoKg: '4500.00', volumenM3: '3.240', vehiculo: { placa: vehiculos.grande.placa }, observaciones: null });
    expect(cambiada.json().entregasDetalle.map((x: { salidaId: string }) => x.salidaId).sort()).toEqual([e.A.salidaId, e.C.salidaId].sort());
    // La varilla quedó libre otra vez
    expect((await llamar('GET', despachador, `/despachos/pendientes?zonaId=SIN_ZONA&sucursalId=${sucursalId}`)).json().listas.some((x: { salidaId: string }) => x.salidaId === e.B.salidaId)).toBe(true);

    // La base de datos tampoco deja pasar una carga mayor a la capacidad
    await expect(prisma.$executeRaw`UPDATE "ruta" SET "vehiculo_id" = ${vehiculos.pequeno.id}::uuid WHERE "id" = ${rutaId}::uuid`).rejects.toThrow(/supera la capacidad/);
    // Ni bajar la capacidad del vehículo por debajo de lo planeado
    const baja = await llamar('PUT', despachador, `/despachos/vehiculos/${vehiculos.grande.id}`, { placa: vehiculos.grande.placa, tipo: 'PROPIO', capacidadKg: '4000', capacidadM3: '20' });
    expect(baja.json()).toMatchObject({ codigo: 'CAPACIDAD_EXCEDIDA', mensaje: expect.stringMatching(/^No se puede reducir la capacidad/) });
  });

  it('cargue, manifiesto con QR y salida por portería entrega por entrega', async () => {
    const antes = (await llamar('GET', despachador, `/despachos/rutas/${rutaId}/manifiesto`)).json();
    expect(antes.codigos).toEqual([]);
    expect((await llamar('POST', vendedor, `/despachos/rutas/${rutaId}/cargue`)).statusCode).toBe(403);
    const c = await llamar('POST', despachador, `/despachos/rutas/${rutaId}/cargue`);
    expect(c.statusCode).toBe(200);
    expect(c.json()).toMatchObject({ estado: 'EN_CARGUE', cargue: { por: 'Prueba DESPACHADOR' }, permisos: { editar: false, cargar: false, volverAPlanear: true, anular: true } });
    expect((await llamar('PUT', despachador, `/despachos/rutas/${rutaId}`, { fecha: hoy(), vehiculoId: vehiculos.grande.id, conductorId: conductor.id, salidaIds: [e.A.salidaId] })).statusCode).toBe(409);

    const man = (await llamar('GET', despachador, `/despachos/rutas/${rutaId}/manifiesto`)).json();
    expect(man.codigos).toHaveLength(2);
    expect(man.codigos[0]).toMatchObject({ codigo: expect.stringMatching(/^OS\d{6}-[A-Z2-7]{16}$/), qr: expect.stringMatching(/^data:image\/png;base64,/) });
    expect(man.carga).toEqual([{ sku: p.cemento.sku, nombre: `Producto cemento ${s}`, unidad: 'UND', cantidadBase: '90', pesoKg: '4500.00' }]);
    const codigo = (id: string) => man.codigos.find((x: { salidaId: string }) => x.salidaId === id).codigo as string;

    // El vehículo y el conductor quedan ocupados por esta ruta
    const otra = (await nuevaRuta([e.B.salidaId], 'grande')).json();
    expect((await llamar('POST', despachador, `/despachos/rutas/${otra.id}/cargue`)).json()).toMatchObject({ codigo: 'TRANSICION_INVALIDA', mensaje: `El vehículo ${vehiculos.grande.placa} está en la ruta ${c.json().numero}` });
    await llamar('PUT', despachador, `/despachos/rutas/${otra.id}`, { fecha: hoy(), vehiculoId: vehiculos.pequeno.id, conductorId: conductor.id, salidaIds: [e.B.salidaId] });
    expect((await llamar('POST', despachador, `/despachos/rutas/${otra.id}/cargue`)).json()).toMatchObject({ mensaje: `Prueba CONDUCTOR está en la ruta ${c.json().numero}` });
    expect((await llamar('GET', despachador, '/despachos/opciones')).json().conductores.find((x: { id: string }) => x.id === conductor.id).enRuta).toBe(c.json().numero);
    expect((await llamar('POST', despachador, `/despachos/rutas/${otra.id}/anulacion`, { motivo: 'Se reprograma' })).json()).toMatchObject({ estado: 'ANULADA', anulacion: { motivo: 'Se reprograma' } });

    const vista = (await llamar('POST', portero, '/entregas/porteria/consulta', { codigo: codigo(e.A.salidaId) })).json();
    expect(vista).toMatchObject({
      puedeAutorizar: true,
      salida: { tipo: 'DOMICILIO', estado: 'CARGADO', ruta: { id: rutaId, estado: 'EN_CARGUE', placa: vehiculos.grande.placa, conductor: 'Prueba CONDUCTOR', entregas: 2, validadas: 0 } },
    });
    const custodiaAntes = await prisma.inventarioSaldo.findUniqueOrThrow({ where: { producto_id_bodega_id: { producto_id: p.cemento.id, bodega_id: mostradorId } } });
    const sale = (await llamar('POST', portero, '/entregas/porteria/salida', { codigo: codigo(e.A.salidaId) })).json();
    expect(sale).toMatchObject({ ruta: { numero: c.json().numero, entregas: 2, validadas: 1, enRuta: false } });
    // En camino sigue a cargo de la empresa: la custodia baja con la prueba de entrega
    const custodiaDespues = await prisma.inventarioSaldo.findUniqueOrThrow({ where: { producto_id_bodega_id: { producto_id: p.cemento.id, bodega_id: mostradorId } } });
    expect(custodiaDespues.custodia.toString()).toBe(custodiaAntes.custodia.toString());
    expect(custodiaDespues.fisico.toString()).toBe(custodiaAntes.fisico.toString());
    expect((await prisma.ordenSalida.findUniqueOrThrow({ where: { id: e.A.salidaId } })).estado).toBe('EN_RUTA');

    // Con una entrega afuera la ruta no se devuelve ni se anula
    expect((await llamar('POST', despachador, `/despachos/rutas/${rutaId}/planeacion`)).statusCode).toBe(409);
    expect((await llamar('POST', despachador, `/despachos/rutas/${rutaId}/anulacion`, { motivo: 'Cambio de planes' })).statusCode).toBe(409);
    expect((await llamar('GET', despachador, `/despachos/rutas/${rutaId}`)).json()).toMatchObject({ estado: 'EN_CARGUE', validadas: 1, permisos: { volverAPlanear: false, anular: false } });

    const ultima = (await llamar('POST', portero, '/entregas/porteria/salida', { codigo: codigo(e.C.salidaId) })).json();
    expect(ultima).toMatchObject({ ruta: { validadas: 2, enRuta: true } });
    const enCamino = (await llamar('GET', despachador, `/despachos/rutas/${rutaId}`)).json();
    expect(enCamino).toMatchObject({ estado: 'EN_RUTA', salioEn: expect.any(String) });
    expect(enCamino.entregasDetalle.every((x: { porteria: unknown; estado: string }) => x.porteria && x.estado === 'EN_RUTA')).toBe(true);
    expect((await llamar('GET', despachador, `/despachos/rutas/${rutaId}/manifiesto`)).json().codigos).toEqual([]);
    const otraVez = await llamar('POST', portero, '/entregas/porteria/salida', { codigo: codigo(e.A.salidaId) });
    expect(otraVez.json()).toMatchObject({ codigo: 'QR_UTILIZADO' });

    // La base de datos no deja salir un domicilio sin portería ni borrar la planilla
    await expect(prisma.$executeRaw`UPDATE "orden_salida" SET "estado" = 'ENTREGADO' WHERE "id" = ${e.A.salidaId}::uuid`).rejects.toThrow(/prueba de entrega/);
    await expect(prisma.$executeRaw`DELETE FROM "ruta" WHERE "id" = ${rutaId}::uuid`).rejects.toThrow();
  });

  it('devuelta a planeación, los QR impresos no sirven; anulada, sus entregas quedan libres', async () => {
    const r = (await nuevaRuta([e.B.salidaId], 'pequeno', { conductorId: conductor2.id })).json();
    await llamar('POST', despachador, `/despachos/rutas/${r.id}/cargue`);
    const codigo = (await llamar('GET', despachador, `/despachos/rutas/${r.id}/manifiesto`)).json().codigos[0].codigo as string;
    const planeada = await llamar('POST', despachador, `/despachos/rutas/${r.id}/planeacion`);
    expect(planeada.json()).toMatchObject({ estado: 'PLANEADA', cargue: null, permisos: { editar: true } });
    const vista = (await llamar('POST', portero, '/entregas/porteria/consulta', { codigo })).json();
    expect(vista).toMatchObject({ puedeAutorizar: false, motivo: `La ruta ${r.numero} no tiene el cargue confirmado` });
    expect((await llamar('POST', portero, '/entregas/porteria/salida', { codigo })).statusCode).toBe(409);

    expect((await llamar('POST', despachador, `/despachos/rutas/${r.id}/anulacion`, { motivo: 'no' })).statusCode).toBe(400);
    const anulada = await llamar('POST', despachador, `/despachos/rutas/${r.id}/anulacion`, { motivo: 'El cliente pidió entregar mañana' });
    expect(anulada.json()).toMatchObject({ estado: 'ANULADA', entregas: 0, anulacion: { por: 'Prueba DESPACHADOR', motivo: 'El cliente pidió entregar mañana' }, permisos: { anular: false } });
    expect((await llamar('GET', despachador, `/despachos/pendientes?zonaId=SIN_ZONA&sucursalId=${sucursalId}`)).json().listas.some((x: { salidaId: string }) => x.salidaId === e.B.salidaId)).toBe(true);
    const cerradas = (await llamar('GET', despachador, `/despachos/rutas?estado=CERRADAS&sucursalId=${sucursalId}`)).json();
    expect(cerradas.elementos.map((x: { id: string }) => x.id)).toContain(r.id);
  });

  it('el conductor ve solo sus rutas y no puede planear', async () => {
    const suyas = (await llamar('GET', conductor, '/despachos/rutas')).json();
    expect(suyas.elementos.map((x: { id: string }) => x.id)).toEqual([rutaId]);
    expect((await llamar('GET', conductor, `/despachos/rutas/${rutaId}`)).json()).toMatchObject({ estado: 'EN_RUTA', permisos: { editar: false, cargar: false, volverAPlanear: false, anular: false } });
    expect((await llamar('GET', conductor2, `/despachos/rutas/${rutaId}`)).statusCode).toBe(404);
    expect((await llamar('GET', conductor2, '/despachos/rutas')).json().total).toBe(0);
    expect((await llamar('POST', conductor, '/despachos/rutas', { sucursalId, fecha: hoy(), vehiculoId: vehiculos.pequeno.id, conductorId: conductor.id, salidaIds: [e.B.salidaId] })).statusCode).toBe(403);
    // Un vehículo en camino no se inactiva
    const inactivar = await llamar('PUT', despachador, `/despachos/vehiculos/${vehiculos.grande.id}`, { placa: vehiculos.grande.placa, tipo: 'PROPIO', capacidadKg: '5000', capacidadM3: '20', estado: 'INACTIVO' });
    expect(inactivar.json()).toMatchObject({ codigo: 'TRANSICION_INVALIDA', mensaje: expect.stringMatching(/está en la ruta RT-/) });
    expect((await llamar('GET', despachador, '/despachos/vehiculos')).json().find((v: { id: string }) => v.id === vehiculos.grande.id).enUso).toMatch(/^RT-/);
  });
});