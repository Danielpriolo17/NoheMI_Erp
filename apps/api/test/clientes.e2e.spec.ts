/**
 * E2E · RF-12 · Clientes y cupos de crédito sobre PostgreSQL y Redis reales: alta con NIT
 * verificado, alcance por rol (el vendedor solo modifica sus clientes y nunca el crédito),
 * condiciones de cartera, bloqueo y desbloqueo, obras, personas autorizadas, validación del
 * cupo en tiempo real y aplicación automática de la lista del cliente al liquidar precios.
 */
import { randomUUID } from 'node:crypto';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { crearPrismaClient, type PrismaClient } from '@nohemi/db';
import { digitoVerificacion } from '@nohemi/domain-core';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/app.setup';
import type { PrismaService } from '../src/infra/prisma/prisma.service';
import { creditoDe } from '../src/modulos/ventas/aplicacion/administrar-clientes.caso-uso';
import { Argon2Hasher } from '../src/modulos/identidad/infraestructura/argon2.hasher';
import { PrismaClientesRepositorio } from '../src/modulos/ventas/infraestructura/prisma-clientes.repositorio';

const ORIGEN = { origin: 'http://localhost:3000' };
const CLAVE = 'ClaveDePrueba#2026';
const s = randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();
/** NIT aleatorio de 9 dígitos que empieza por 9 (persona jurídica). */
const nitAleatorio = () => `9${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;

type Cookies = Record<string, string>;
let app: NestFastifyApplication;
let prisma: PrismaClient;
let gerente: Cookies;
let contador: Cookies;
let vendedor: Cookies;
let vendedor2: Cookies;
let cajero: Cookies;
let bodeguero: Cookies;
let vendedorId: string;
let cajeroId: string;
let gerenteId: string;
let mostrador: string;
let contratista: string;
let categoriaId: string;
let productoId: string;
let presentacionId: string;
const clientes: string[] = [];
const listasPrueba: string[] = [];

async function sesion(rol: string): Promise<{ cookies: Cookies; id: string }> {
  const username = `cli_${randomUUID().slice(0, 8)}`;
  const r = await prisma.rol.findUniqueOrThrow({ where: { codigo: rol } });
  const u = await prisma.usuario.create({
    data: { username, nombre_completo: `Prueba ${rol}`, password_hash: await new Argon2Hasher().generar(CLAVE), debe_cambiar_clave: false, usuario_rol_usuario: { create: { rol_id: r.id } } },
  });
  const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', headers: ORIGEN, payload: { username, password: CLAVE } });
  return { cookies: { nh_sesion: login.cookies.find((c) => c.name === 'nh_sesion')?.value ?? '' }, id: u.id };
}

const llamar = (metodo: 'GET' | 'POST' | 'PUT', cookies: Cookies, url: string, payload?: object) =>
  app.inject({ method: metodo, url: `/api/v1${url}`, headers: ORIGEN, cookies, ...(payload ? { payload } : {}) });

async function crearCliente(quien: Cookies, datos: object = {}): Promise<{ id: string; nit: string }> {
  const nit = nitAleatorio();
  const r = await llamar('POST', quien, '/ventas/clientes', { tipoIdentificacion: 'NIT', numeroIdentificacion: nit, razonSocial: `Constructora Ñandú ${s} ${nit}`, ...datos });
  expect(r.statusCode).toBe(201);
  clientes.push(r.json().id);
  return { id: r.json().id, nit };
}

beforeAll(async () => {
  const modulo = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = modulo.createNestApplication<NestFastifyApplication>(new FastifyAdapter({ genReqId: () => randomUUID() }));
  await configurarApp(app);
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  prisma = crearPrismaClient({ connectionString: process.env.DATABASE_URL as string });
  const g = await sesion('ADMIN');
  gerente = g.cookies;
  gerenteId = g.id;
  contador = (await sesion('CONTADOR')).cookies;
  const v = await sesion('VENDEDOR');
  vendedor = v.cookies;
  vendedorId = v.id;
  vendedor2 = (await sesion('VENDEDOR')).cookies;
  const c = await sesion('CAJERO');
  cajero = c.cookies;
  cajeroId = c.id;
  bodeguero = (await sesion('BODEGUERO')).cookies;
  mostrador = (await prisma.listaPrecio.findFirstOrThrow({ where: { es_predeterminada: true } })).id;
  contratista = (await prisma.listaPrecio.findUniqueOrThrow({ where: { codigo: 'CONTRATISTA' } })).id;

  const m = (await llamar('GET', gerente, '/catalogo/maestros')).json() as { unidades: { id: string; codigo: string }[]; impuestos: { id: string; codigo: string }[] };
  const und = m.unidades.find((u) => u.codigo === 'UND')?.id;
  categoriaId = (await llamar('POST', gerente, '/catalogo/categorias', { codigo: `K${s}`, nombre: `Clientes ${s}`, margenMinimoPct: '10' })).json().id;
  const p = await llamar('POST', gerente, '/catalogo/productos', {
    sku: `CLI-${s}`,
    nombre: `Producto clientes ${s}`,
    categoriaId,
    unidadBaseId: und,
    impuestoId: m.impuestos.find((i) => i.codigo === 'IVA19')?.id,
    presentaciones: [{ unidadId: und, factor: '1', esCompra: true, esVenta: true, predeterminadaVenta: true, codigos: [] }],
  });
  expect(p.statusCode).toBe(201);
  productoId = p.json().id;
  presentacionId = (await prisma.productoUnidad.findFirstOrThrow({ where: { producto_id: productoId } })).id;
});

afterAll(async () => {
  // Nada se borra: lo creado por la prueba queda inactivo y fuera de la aplicación
  await prisma.cliente.updateMany({ where: { id: { in: clientes } }, data: { estado: 'INACTIVO', bloqueado_mora: false, bloqueo_motivo: null, bloqueado_en: null, bloqueado_por_id: null } });
  await prisma.listaPrecio.updateMany({ where: { id: { in: listasPrueba } }, data: { estado: 'INACTIVO' } });
  await prisma.producto.updateMany({ where: { id: productoId }, data: { estado: 'INACTIVO' } });
  await prisma.categoria.updateMany({ where: { id: categoriaId }, data: { estado: 'INACTIVO' } });
  await app.close();
  await prisma.$disconnect();
});

describe('Clientes (RF-12)', () => {
  it('quien vende crea clientes de contado con NIT verificado; no fija crédito ni duplica', async () => {
    expect((await llamar('GET', bodeguero, '/ventas/clientes')).statusCode).toBe(403);
    expect((await llamar('POST', bodeguero, '/ventas/clientes', { tipoIdentificacion: 'CC', numeroIdentificacion: '1023456', razonSocial: 'No permitido' })).statusCode).toBe(403);

    const nit = nitAleatorio();
    const dvMalo = String((Number(digitoVerificacion(nit)) + 1) % 10);
    const malo = await llamar('POST', vendedor, '/ventas/clientes', { tipoIdentificacion: 'NIT', numeroIdentificacion: `${nit}-${dvMalo}`, razonSocial: 'DV equivocado' });
    expect(malo.statusCode).toBe(400);
    expect(malo.json().mensaje).toContain('dígito de verificación');

    const opciones = (await llamar('GET', vendedor, '/ventas/clientes/opciones')).json();
    expect(opciones.fijaCondiciones).toBe(false);
    expect(opciones.vendedores.map((x: { id: string }) => x.id)).toContain(vendedorId);
    expect(opciones.vendedores.map((x: { id: string }) => x.id)).not.toContain(cajeroId);

    const conCredito = await llamar('POST', vendedor, '/ventas/clientes', {
      tipoIdentificacion: 'NIT',
      numeroIdentificacion: nit,
      razonSocial: 'Se regala crédito',
      condiciones: { segmento: 'MAYORISTA', listaPrecioId: contratista, cupoCredito: '9000000', plazoDias: 60 },
    });
    expect(conCredito.statusCode).toBe(403);

    const r = await llamar('POST', vendedor, '/ventas/clientes', { tipoIdentificacion: 'NIT', numeroIdentificacion: `${nit.slice(0, 3)}.${nit.slice(3, 6)}.${nit.slice(6)}`, razonSocial: `Ferretería Álamo ${s}`, email: 'COMPRAS@Alamo.co' });
    expect(r.statusCode).toBe(201);
    clientes.push(r.json().id);
    expect(r.json().identificacion).toBe(`${nit.slice(0, 3)}.${nit.slice(3, 6)}.${nit.slice(6)}-${digitoVerificacion(nit)}`);

    const d = (await llamar('GET', vendedor, `/ventas/clientes/${r.json().id}`)).json();
    expect(d).toMatchObject({ segmento: 'MOSTRADOR', lista: { id: mostrador }, cupoCredito: '0.00', email: 'compras@alamo.co', estadoCredito: 'CONTADO', esProveedor: false });
    expect(d.credito).toMatchObject({ estado: 'CONTADO', puedeVenderCredito: false });
    expect(d.permisos).toEqual({ editarFicha: true, editarCondiciones: false, bloquear: false, desbloquear: false });
    expect(d.cartera).toBeUndefined();

    const dup = await llamar('POST', cajero, '/ventas/clientes', { tipoIdentificacion: 'NIT', numeroIdentificacion: nit, razonSocial: 'Otra vez' });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().detalle).toMatchObject({ clienteId: r.json().id });
  });

  it('el vendedor edita solo la ficha de sus clientes; las condiciones y el bloqueo son de cartera', async () => {
    const { id } = await crearCliente(vendedor);
    const ficha = { razonSocial: `Obras Civiles ${s}`, telefono: '3001234567', ciudad: 'Medellín', estado: 'ACTIVO' };
    expect((await llamar('PUT', vendedor, `/ventas/clientes/${id}`, ficha)).statusCode).toBe(204);
    expect((await llamar('PUT', vendedor2, `/ventas/clientes/${id}`, ficha)).statusCode).toBe(403);
    expect((await llamar('GET', vendedor2, `/ventas/clientes/${id}`)).json().permisos.editarFicha).toBe(false);
    const condiciones = { segmento: 'CONTRATISTA', listaPrecioId: contratista, cupoCredito: '5000000', plazoDias: 30, diasGracia: 5, vendedorId };
    expect((await llamar('PUT', vendedor, `/ventas/clientes/${id}/condiciones`, condiciones)).statusCode).toBe(403);
    expect((await llamar('POST', vendedor, `/ventas/clientes/${id}/bloqueo`, { motivo: 'Intento del vendedor' })).statusCode).toBe(403);

    expect((await llamar('PUT', contador, `/ventas/clientes/${id}/condiciones`, { ...condiciones, plazoDias: 0 })).statusCode).toBe(400);
    expect((await llamar('PUT', contador, `/ventas/clientes/${id}/condiciones`, { ...condiciones, vendedorId: cajeroId })).statusCode).toBe(400);
    expect((await llamar('PUT', contador, `/ventas/clientes/${id}/condiciones`, condiciones)).statusCode).toBe(204);

    const d = (await llamar('GET', contador, `/ventas/clientes/${id}`)).json();
    expect(d).toMatchObject({ segmento: 'CONTRATISTA', lista: { id: contratista }, cupoCredito: '5000000.00', plazoDias: 30, diasGracia: 5, vendedor: { id: vendedorId }, estadoCredito: 'DISPONIBLE' });
    expect(d.cartera).toEqual([]);
    expect(d.permisos).toEqual({ editarFicha: true, editarCondiciones: true, bloquear: true, desbloquear: true });
    const evento = await prisma.eventoAuditoria.findFirstOrThrow({ where: { accion: 'CONDICIONES_CLIENTE', entidad_id: id } });
    expect(evento.valor_nuevo).toMatchObject({ cupoCredito: '5000000', segmento: 'CONTRATISTA' });
  });

  it('valida el cupo en tiempo real, bloquea por decisión de cartera y aplica la lista del cliente al liquidar', async () => {
    const { id } = await crearCliente(contador, {
      condiciones: { segmento: 'CONTRATISTA', listaPrecioId: contratista, cupoCredito: '2000000', plazoDias: 30, diasGracia: 0, vendedorId: null },
    });
    const ok = (await llamar('GET', cajero, `/ventas/clientes/${id}/credito?monto=2000000`)).json();
    expect(ok).toMatchObject({ aprobado: true, monto: '2000000.00', credito: { estado: 'DISPONIBLE', disponible: '2000000.00' } });
    const excede = (await llamar('GET', vendedor, `/ventas/clientes/${id}/credito?monto=2000000.01`)).json();
    expect(excede.aprobado).toBe(false);
    expect(excede.motivo).toContain('supera el cupo disponible');

    expect((await llamar('POST', contador, `/ventas/clientes/${id}/bloqueo`, { motivo: 'corto' })).statusCode).toBe(400);
    expect((await llamar('POST', contador, `/ventas/clientes/${id}/bloqueo`, { motivo: 'Cheque devuelto por fondos insuficientes' })).statusCode).toBe(204);
    expect((await llamar('POST', contador, `/ventas/clientes/${id}/bloqueo`, { motivo: 'Cheque devuelto por fondos insuficientes' })).statusCode).toBe(400);
    const bloqueado = (await llamar('GET', cajero, `/ventas/clientes/${id}/credito?monto=1`)).json();
    expect(bloqueado).toMatchObject({ aprobado: false, credito: { estado: 'BLOQUEADO_MANUAL' } });
    expect(bloqueado.motivo).toContain('Cheque devuelto');
    const lista = (await llamar('GET', vendedor, `/ventas/clientes?credito=BLOQUEADOS&q=${encodeURIComponent(`ñandu ${s}`)}`)).json();
    expect(lista.elementos.map((x: { id: string }) => x.id)).toContain(id);
    expect((await llamar('POST', vendedor, `/ventas/clientes/${id}/desbloqueo`, { motivo: 'El vendedor no puede' })).statusCode).toBe(403);
    expect((await llamar('POST', contador, `/ventas/clientes/${id}/desbloqueo`, { motivo: 'Consignó el valor del cheque' })).statusCode).toBe(204);
    expect((await llamar('GET', contador, `/ventas/clientes/${id}`)).json()).toMatchObject({ estadoCredito: 'DISPONIBLE', bloqueo: null });
    expect(await prisma.eventoAuditoria.count({ where: { entidad_id: id, accion: { in: ['BLOQUEAR_CREDITO', 'DESBLOQUEAR_CREDITO'] } } })).toBe(2);

    // Sin precio en ninguna lista la línea sale con SIN_PRECIO, pero la liquidación indica la lista aplicada
    const liq = await llamar('POST', vendedor, '/ventas/precios/liquidar', { clienteId: id, lineas: [{ productoUnidadId: presentacionId, cantidad: '1' }] });
    expect(liq.statusCode).toBe(200);
    expect(liq.json()).toMatchObject({ lista: { id: contratista, codigo: 'CONTRATISTA' }, cliente: { id }, bloqueada: true });
    expect(liq.json().lineas[0].error).toMatchObject({ codigo: 'SIN_PRECIO' });
    const sinLinea = await llamar('POST', vendedor, '/ventas/precios/liquidar', { clienteId: randomUUID(), lineas: [{ productoUnidadId: randomUUID(), cantidad: '1' }] });
    expect(sinLinea.statusCode).toBe(404);
  });

  it('obras y personas autorizadas: nombres únicos entre las activas y reactivación sin duplicar', async () => {
    const { id } = await crearCliente(vendedor);
    const obra = { nombreObra: 'Edificio Mirador', direccion: 'Calle 10 # 43-21, El Poblado', ciudad: 'Medellín', contacto: 'Ing. Pérez', telefono: '3110000000', latitud: '6.2088', longitud: '-75.5679' };
    const o = await llamar('POST', vendedor, `/ventas/clientes/${id}/obras`, obra);
    expect(o.statusCode).toBe(201);
    expect((await llamar('POST', vendedor, `/ventas/clientes/${id}/obras`, { ...obra, nombreObra: ' edificio mirador ' })).statusCode).toBe(409);
    expect((await llamar('POST', vendedor, `/ventas/clientes/${id}/obras`, { ...obra, nombreObra: 'Bodega Sur', longitud: '' })).statusCode).toBe(400);
    expect((await llamar('POST', vendedor2, `/ventas/clientes/${id}/obras`, { ...obra, nombreObra: 'Ajena' })).statusCode).toBe(403);
    expect((await llamar('PUT', vendedor, `/ventas/clientes/${id}/obras/${o.json().id}`, { ...obra, estado: 'INACTIVO' })).statusCode).toBe(204);
    expect((await llamar('POST', vendedor, `/ventas/clientes/${id}/obras`, obra)).statusCode).toBe(201);
    expect((await llamar('PUT', vendedor, `/ventas/clientes/${randomUUID()}/obras/${o.json().id}`, { ...obra, estado: 'ACTIVO' })).statusCode).toBe(404);

    const persona = { nombre: 'Juan Maestro', numeroIdentificacion: '71.234.567', cargo: 'Maestro de obra' };
    const p = await llamar('POST', vendedor, `/ventas/clientes/${id}/autorizados`, persona);
    expect(p.statusCode).toBe(201);
    expect((await llamar('POST', vendedor, `/ventas/clientes/${id}/autorizados`, { ...persona, numeroIdentificacion: '71234567' })).statusCode).toBe(409);
    expect((await llamar('PUT', vendedor, `/ventas/clientes/${id}/autorizados/${p.json().id}`, { ...persona, estado: 'INACTIVO' })).statusCode).toBe(204);
    const otra = await llamar('POST', vendedor, `/ventas/clientes/${id}/autorizados`, { ...persona, cargo: 'Residente' });
    expect(otra.statusCode).toBe(201);
    expect(otra.json().id).toBe(p.json().id);

    const d = (await llamar('GET', cajero, `/ventas/clientes/${id}`)).json();
    expect(d.obras.filter((x: { estado: string }) => x.estado === 'ACTIVO')).toHaveLength(1);
    expect(d.obras[0]).toMatchObject({ nombreObra: 'Edificio Mirador', latitud: '6.2088', longitud: '-75.5679', estado: 'ACTIVO' });
    expect(d.autorizados).toEqual([expect.objectContaining({ numeroIdentificacion: '71234567', cargo: 'Residente', estado: 'ACTIVO' })]);
    expect(d.permisos.editarFicha).toBe(false);
  });

  it('busca sin tildes y por NIT; no inactiva una lista asignada ni un cliente con material en custodia de cartera', async () => {
    const { id, nit } = await crearCliente(contador);
    const porNombre = (await llamar('GET', cajero, `/ventas/clientes?q=${encodeURIComponent(`NANDU ${s} ${nit}`)}`)).json();
    expect(porNombre.elementos.map((x: { id: string }) => x.id)).toEqual([id]);
    const porNit = (await llamar('GET', cajero, `/ventas/clientes?q=${nit.slice(0, 7)}&estado=TODOS`)).json();
    expect(porNit.elementos.map((x: { id: string }) => x.id)).toContain(id);
    expect((await llamar('GET', cajero, `/ventas/clientes?q=${nit}&credito=CREDITO`)).json().elementos).toEqual([]);

    const lista = await llamar('POST', gerente, '/ventas/listas', { codigo: `C${s}`, nombre: `Convenio ${s}`, segmento: 'INSTITUCIONAL' });
    expect(lista.statusCode).toBe(201);
    listasPrueba.push(lista.json().id);
    const condiciones = { segmento: 'INSTITUCIONAL', listaPrecioId: lista.json().id, cupoCredito: '0', plazoDias: 0, diasGracia: 0, vendedorId: null };
    expect((await llamar('PUT', contador, `/ventas/clientes/${id}/condiciones`, condiciones)).statusCode).toBe(204);
    const inactivar = await llamar('PUT', gerente, `/ventas/listas/${lista.json().id}`, { nombre: `Convenio ${s}`, segmento: 'INSTITUCIONAL', descripcion: null, estado: 'INACTIVO' });
    expect(inactivar.statusCode).toBe(400);
    expect(inactivar.json().mensaje).toContain('asignada a 1 cliente activo');

    const ficha = { razonSocial: `Convenio Inactivo ${s}`, estado: 'INACTIVO' };
    expect((await llamar('PUT', contador, `/ventas/clientes/${id}`, ficha)).statusCode).toBe(204);
    const r = await llamar('PUT', gerente, `/ventas/listas/${lista.json().id}`, { nombre: `Convenio ${s}`, segmento: 'INSTITUCIONAL', descripcion: null, estado: 'INACTIVO' });
    expect(r.statusCode).toBe(204);
    const liq = await llamar('POST', vendedor, '/ventas/precios/liquidar', { clienteId: id, lineas: [{ productoUnidadId: randomUUID(), cantidad: '1' }] });
    expect(liq.statusCode).toBe(400);
  });

  it('calcula cupo utilizado y mora desde la cartera (transacción revertida: no deja facturas de prueba)', async () => {
    const { id } = await crearCliente(contador, {
      condiciones: { segmento: 'MAYORISTA', listaPrecioId: mostrador, cupoCredito: '1000000', plazoDias: 30, diasGracia: 3, vendedorId: null },
    });
    const REVERTIR = new Error('revertir');
    const hoy = '2026-12-22';
    await expect(
      prisma.$transaction(async (tx) => {
        const uno = async (sql: string, ...p: unknown[]) => ((await tx.$queryRawUnsafe(sql, ...p)) as { id: string }[])[0]?.id as string;
        const suc = await uno(`INSERT INTO sucursal (id, codigo, nombre, actualizado_en) VALUES (gen_random_uuid(), $1, 'Sede cartera', now()) RETURNING id`, `K${s}`);
        const bod = await uno(
          `INSERT INTO bodega (id, sucursal_id, codigo, nombre, tipo, permite_facturacion, actualizado_en) VALUES (gen_random_uuid(), $1::uuid, $2, 'Mostrador', 'MOSTRADOR', true, now()) RETURNING id`,
          suc,
          `K${s}-M`,
        );
        const ter = await uno(
          `INSERT INTO terminal (id, codigo, nombre, tipo, sucursal_id, bodega_descarga_id, actualizado_en) VALUES (gen_random_uuid(), $1, 'Caja cartera', 'POS', $2::uuid, $3::uuid, now()) RETURNING id`,
          `K${s}`,
          suc,
          bod,
        );
        const turno = await uno(
          `INSERT INTO turno_caja (id, terminal_id, cajero_id, sucursal_id, base_inicial, base_entregada_por_id, terminal_abierto_id, cajero_abierto_id)
           VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3::uuid, 0, $4::uuid, $1::uuid, $2::uuid) RETURNING id`,
          ter,
          cajeroId,
          suc,
          gerenteId,
        );
        const cons = await uno(
          `INSERT INTO consecutivo (id, tipo_documento, prefijo, terminal_id, rango_desde, rango_hasta, siguiente, actualizado_en)
           VALUES (gen_random_uuid(), 'TIRILLA_POS', $1, $2::uuid, 1, 1000, 3, now()) RETURNING id`,
          `K${s}`,
          ter,
        );
        // Una factura vencida hace 5 días (gracia: 3) y otra al día
        for (const [numero, valor, saldo, vence] of [[1, '600000', '450000', '2026-12-17'], [2, '400000', '400000', '2027-01-10']] as const) {
          const f = await uno(
            `INSERT INTO factura (id, tipo, prefijo, numero, consecutivo_id, cliente_id, cajero_id, terminal_id, turno_caja_id, sucursal_id, es_credito,
               fecha_contable, fecha_vencimiento, subtotal, impuestos, total, estado_fiscal)
             VALUES (gen_random_uuid(), 'POS', $1, $2, $3::uuid, $4::uuid, $5::uuid, $6::uuid, $7::uuid, $8::uuid, true, '2026-11-17', $9::date, $10::numeric, 0, $10::numeric, 'ACEPTADA')
             RETURNING id`,
            `K${s}`,
            numero,
            cons,
            id,
            cajeroId,
            ter,
            turno,
            suc,
            vence,
            valor,
          );
          await tx.$executeRawUnsafe(
            `INSERT INTO cuenta_por_cobrar (id, factura_id, cliente_id, valor_original, saldo, fecha_vencimiento, actualizado_en)
             VALUES (gen_random_uuid(), $1::uuid, $2::uuid, $3::numeric, $4::numeric, $5::date, now())`,
            f,
            id,
            valor,
            saldo,
            vence,
          );
        }

        const repo = new PrismaClientesRepositorio({ cliente: tx } as unknown as PrismaService);
        const cartera = await repo.cartera(id, hoy);
        expect(cartera).toEqual({ utilizado: '850000', vencido: { facturas: 1, saldo: '450000', diasMoraMax: 5 } });
        const ref = await repo.referencia(id);
        const credito = creditoDe({ activo: true, cupo: ref?.cupo ?? '0', plazoDias: 30, diasGracia: 3, bloqueoMotivo: null, cartera });
        expect(credito).toMatchObject({ estado: 'BLOQUEADO_MORA', utilizado: '850000.00', disponible: '150000.00', puedeVenderCredito: false });
        const cuentas = await repo.cuentasAbiertas(id, hoy);
        expect(cuentas.map((c) => [c.factura, c.saldo, c.diasMora])).toEqual([
          [`K${s}-1`, '450000.00', 5],
          [`K${s}-2`, '400000.00', -19],
        ]);
        const filas = await repo.listar({ q: `ñandú ${s}`, estado: 'ACTIVO', credito: 'BLOQUEADOS', limite: 100 }, hoy, 100);
        expect(filas.map((f) => f.id)).toContain(id);
        throw REVERTIR;
      }),
    ).rejects.toBe(REVERTIR);
    expect(await prisma.cuentaPorCobrar.count({ where: { cliente_id: id } })).toBe(0);
  });
});