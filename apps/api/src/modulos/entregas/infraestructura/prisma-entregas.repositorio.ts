import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@nohemi/db';
import type {
  AntiguedadCustodia, ConciliacionCustodia, EstadoAlistamiento, EstadoCustodia, EstadoOrdenSalida, FiltroAlistamientoValidado, FiltroConciliacionValidado, ListaAlistamiento,
  OrdenAlistamientoResumen, SalidaAutorizada, ValeDetalle, ValeEmitido,
} from '@nohemi/contracts';
import { type DomainError, type Result, dec, domainError, err, formatoNit, ok } from '@nohemi/domain-core';
import { traducirErrorBaseDatos } from '../../../comun/errores/errores-base-datos';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import { RechazoTransaccion, type Transaccion } from '../../inventario/infraestructura/motor-kardex';
import type { Alcance, EntregasRepositorio, FacturaCustodia, OrdenAlistamientoBruta, SalidaBruta } from '../aplicacion/puertos';
import { type CierreAlistamiento, diasEntre, hashCodigo, numeroDocumento } from '../dominio/entregas';

const NIT_CONSUMIDOR_FINAL = '222222222222';
const identificacion = (numero: string, dv: string | null) => (numero === NIT_CONSUMIDOR_FINAL ? numero : formatoNit(numero, dv));
const documento = (f: { prefijo: string; numero: bigint }) => `${f.prefijo}${f.numero}`;
const fecha = (d: Date) => d.toISOString().slice(0, 10);

const rechazar = (codigo: DomainError['codigo'], mensaje: string): never => {
  throw new RechazoTransaccion(domainError(codigo, mensaje));
};

const INCLUYE_ORDEN = {
  bodega: { select: { id: true, nombre: true, sucursal_id: true } },
  factura: { select: { id: true, prefijo: true, numero: true, modalidad_entrega: true, cliente: { select: { tercero: { select: { razon_social: true } } } } } },
  vale_retiro: { select: { numero: true } },
  asignado_a: { select: { nombre_completo: true } },
  _count: { select: { orden_alistamiento_lineas: true } },
} satisfies Prisma.OrdenAlistamientoInclude;

type FilaOrden = Prisma.OrdenAlistamientoGetPayload<{ include: typeof INCLUYE_ORDEN }>;

const resumen = (o: FilaOrden): OrdenAlistamientoResumen => ({
  id: o.id,
  numero: o.numero,
  estado: o.estado,
  origen: o.vale_retiro_id ? 'VALE' : 'VENTA',
  modalidad: o.factura.modalidad_entrega,
  bodega: { id: o.bodega.id, nombre: o.bodega.nombre },
  factura: { id: o.factura.id, documento: documento(o.factura) },
  cliente: o.factura.cliente.tercero.razon_social,
  vale: o.vale_retiro?.numero ?? null,
  lineas: o._count.orden_alistamiento_lineas,
  asignadoA: o.asignado_a?.nombre_completo ?? null,
  creadoEn: o.creado_en.toISOString(),
  iniciadoEn: o.iniciado_en?.toISOString() ?? null,
  finalizadoEn: o.finalizado_en?.toISOString() ?? null,
});

const INCLUYE_SALIDA = {
  factura: {
    select: {
      id: true, prefijo: true, numero: true, fecha_emision: true, cajero_id: true, sucursal_id: true,
      cliente: { select: { tercero: { select: { razon_social: true, numero_identificacion: true, dv: true } } } },
    },
  },
  orden_alistamiento: { select: { numero: true, bodega: { select: { nombre: true } } } },
  vale_retiro: { select: { numero: true, persona_autorizada: { select: { nombre: true, numero_identificacion: true } } } },
  porteria_usuario: { select: { nombre_completo: true } },
  orden_salida_lineas: {
    include: { factura_linea: { select: { producto: { select: { sku: true, nombre: true, unidad_base: { select: { codigo: true } } } } } } },
    orderBy: { id: 'asc' },
  },
} satisfies Prisma.OrdenSalidaInclude;

type FilaSalida = Prisma.OrdenSalidaGetPayload<{ include: typeof INCLUYE_SALIDA }>;

const salidaBruta = (s: FilaSalida): SalidaBruta => ({
  id: s.id,
  numero: s.numero,
  tipo: s.tipo,
  estado: s.estado,
  factura: { id: s.factura.id, documento: documento(s.factura), fechaEmision: s.factura.fecha_emision.toISOString() },
  cliente: { razonSocial: s.factura.cliente.tercero.razon_social, identificacion: identificacion(s.factura.cliente.tercero.numero_identificacion, s.factura.cliente.tercero.dv) },
  bodega: s.orden_alistamiento?.bodega.nombre ?? '',
  alistamiento: s.orden_alistamiento?.numero ?? null,
  vale: s.vale_retiro ? { numero: s.vale_retiro.numero, persona: s.vale_retiro.persona_autorizada.nombre, identificacion: s.vale_retiro.persona_autorizada.numero_identificacion } : null,
  lineas: s.orden_salida_lineas.map((l) => ({
    sku: l.factura_linea.producto.sku,
    nombre: l.factura_linea.producto.nombre,
    unidad: l.factura_linea.producto.unidad_base.codigo,
    cantidadBase: l.cantidad_base.toString(),
  })),
  porteria: s.porteria_escaneado_en ? { en: s.porteria_escaneado_en.toISOString(), por: s.porteria_usuario?.nombre_completo ?? '' } : null,
  sucursalId: s.factura.sucursal_id,
  cajeroId: s.factura.cajero_id,
});

@Injectable()
export class PrismaEntregasRepositorio implements EntregasRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  private get db() {
    return this.prisma.cliente;
  }

  private async enTransaccion<T>(fn: (tx: Transaccion) => Promise<T>): Promise<Result<T, DomainError>> {
    try {
      return ok(await this.db.$transaction(fn, { timeout: 20_000, maxWait: 10_000 }));
    } catch (e) {
      if (e instanceof RechazoTransaccion) return err(e.error);
      const traducido = traducirErrorBaseDatos(e);
      if (traducido) return err(traducido);
      throw e;
    }
  }

  // — Alistamiento —

  async listarAlistamiento(f: FiltroAlistamientoValidado, a: Alcance): Promise<ListaAlistamiento> {
    const estados: EstadoAlistamiento[] | undefined =
      f.estado === 'ABIERTAS' ? ['PENDIENTE', 'EN_ALISTAMIENTO'] : f.estado === 'TERMINADAS' ? ['ALISTADA', 'CON_FALTANTE'] : [f.estado];
    const q = f.q?.trim();
    const where: Prisma.OrdenAlistamientoWhereInput = {
      estado: { in: estados },
      ...(f.bodegaId ? { bodega_id: f.bodegaId } : {}),
      ...(a.sucursales ? { bodega: { sucursal_id: { in: [...a.sucursales] } } } : {}),
      ...(q
        ? {
            OR: [
              { numero: { contains: q, mode: 'insensitive' } },
              { vale_retiro: { numero: { contains: q, mode: 'insensitive' } } },
              { factura: { cliente: { tercero: { razon_social: { contains: q, mode: 'insensitive' } } } } },
              ...(/^[A-Za-z]*\d+$/.test(q) ? [{ factura: { numero: BigInt(q.replace(/^\D+/, '')) } }] : []),
            ],
          }
        : {}),
    };
    const [total, filas] = await Promise.all([
      this.db.ordenAlistamiento.count({ where }),
      this.db.ordenAlistamiento.findMany({ where, include: INCLUYE_ORDEN, orderBy: f.estado === 'TERMINADAS' ? { finalizado_en: 'desc' } : { creado_en: 'asc' }, take: 100 }),
    ]);
    return { total, elementos: filas.map(resumen) };
  }

  async ordenAlistamiento(id: string): Promise<OrdenAlistamientoBruta | null> {
    const o = await this.db.ordenAlistamiento.findUnique({
      where: { id },
      include: {
        ...INCLUYE_ORDEN,
        orden_salidas: { select: { id: true, numero: true, estado: true } },
        orden_alistamiento_lineas: {
          include: { producto: { select: { sku: true, nombre: true, unidad_base: { select: { codigo: true } } } }, ubicacion: { select: { codigo: true } } },
          orderBy: { id: 'asc' },
        },
      },
    });
    if (!o) return null;
    const salida = o.orden_salidas[0];
    return {
      ...resumen(o),
      lineasDetalle: o.orden_alistamiento_lineas.map((l) => ({
        id: l.id,
        sku: l.producto.sku,
        nombre: l.producto.nombre,
        unidad: l.producto.unidad_base.codigo,
        ubicacion: l.ubicacion?.codigo ?? null,
        cantidadBase: l.cantidad_base.toString(),
        alistadaBase: l.cantidad_alistada_base.toString(),
        faltanteBase: l.faltante_reportado_base.toString(),
      })),
      observaciones: o.observaciones,
      salida: salida ? { id: salida.id, numero: salida.numero, estado: salida.estado } : null,
      sucursalId: o.bodega.sucursal_id,
      bodegaId: o.bodega_id,
      asignadoAId: o.asignado_a_id,
      valeId: o.vale_retiro_id,
      porAlistar: o.orden_alistamiento_lineas.map((l) => ({ id: l.id, sku: l.producto.sku, productoId: l.producto_id, cantidadBase: l.cantidad_base.toString() })),
    };
  }

  async tomar(id: string, usuarioId: string, ahora: Date): Promise<Result<true, DomainError>> {
    const n = await this.db.$executeRaw`
      UPDATE "orden_alistamiento" SET "estado" = 'EN_ALISTAMIENTO', "asignado_a_id" = ${usuarioId}::uuid, "iniciado_en" = ${ahora}
      WHERE "id" = ${id}::uuid AND "estado" = 'PENDIENTE'`;
    return n === 1 ? ok(true) : err(domainError('TRANSICION_INVALIDA', 'Otro bodeguero tomó la orden primero'));
  }

  async finalizar(c: { ordenId: string; cierre: CierreAlistamiento; observaciones: string | null; ahora: Date; codigo: (salidaId: string, numero: string) => string }) {
    return this.enTransaccion(async (tx) => {
      const [o] = await tx.$queryRaw<{ numero: string; estado: string; factura_id: string; bodega_id: string; vale_retiro_id: string | null; modalidad: string }[]>`
        SELECT o."numero", o."estado"::text AS "estado", o."factura_id", o."bodega_id", o."vale_retiro_id", f."modalidad_entrega"::text AS "modalidad"
        FROM "orden_alistamiento" o JOIN "factura" f ON f."id" = o."factura_id"
        WHERE o."id" = ${c.ordenId}::uuid FOR UPDATE OF o`;
      if (!o || o.estado !== 'EN_ALISTAMIENTO') return rechazar('TRANSICION_INVALIDA', 'La orden ya no está en alistamiento');
      for (const l of c.cierre.lineas) {
        await tx.ordenAlistamientoLinea.update({ where: { id: l.id }, data: { cantidad_alistada_base: l.alistada, faltante_reportado_base: l.faltante } });
      }
      await tx.ordenAlistamiento.update({
        where: { id: c.ordenId },
        data: { estado: c.cierre.estado, finalizado_en: c.ahora, observaciones: c.observaciones },
      });
      // CB-02: lo que no se encontró no se vuelve a vender hasta contarlo
      for (const f of c.cierre.faltantes) {
        await tx.$executeRaw`
          UPDATE "inventario_saldo" SET "bloqueado_venta" = true, "motivo_bloqueo" = ${`Faltante de ${f.faltante} al alistar ${o.numero}`}, "actualizado_en" = now()
          WHERE "producto_id" = ${f.productoId}::uuid AND "bodega_id" = ${o.bodega_id}::uuid`;
      }
      // El domicilio sale con la planilla de despacho (hito 3.5); el retiro, por portería
      const esperaDespacho = o.modalidad === 'DOMICILIO' && !o.vale_retiro_id;
      if (esperaDespacho || !c.cierre.hayQueEntregar) return { salida: null, esperaDespacho };
      const lineas = await tx.ordenAlistamientoLinea.findMany({ where: { orden_id: c.ordenId }, select: { id: true, factura_linea_id: true } });
      const porLinea = new Map(lineas.map((l) => [l.id, l.factura_linea_id]));
      const [{ n }] = await tx.$queryRaw<[{ n: bigint }]>`SELECT nextval('orden_salida_seq') AS n`;
      const id = randomUUID();
      const numero = numeroDocumento('OS', n);
      await tx.ordenSalida.create({
        data: {
          id,
          numero,
          tipo: o.vale_retiro_id ? 'RETIRO_PARCIAL' : 'RETIRO_INMEDIATO',
          factura_id: o.factura_id,
          vale_retiro_id: o.vale_retiro_id,
          orden_alistamiento_id: c.ordenId,
          estado: 'CARGADO',
          qr_token_hash: hashCodigo(c.codigo(id, numero)),
          orden_salida_lineas: {
            create: c.cierre.lineas.filter((l) => dec(l.alistada).gt(0)).map((l) => ({ factura_linea_id: porLinea.get(l.id) as string, cantidad_base: l.alistada })),
          },
        },
      });
      return { salida: { id, numero }, esperaDespacho: false };
    });
  }

  // — Salida y portería —

  async salida(id: string): Promise<SalidaBruta | null> {
    const s = await this.db.ordenSalida.findUnique({ where: { id }, include: INCLUYE_SALIDA });
    return s ? salidaBruta(s) : null;
  }

  async salidaPorHash(hash: string): Promise<SalidaBruta | null> {
    const s = await this.db.ordenSalida.findUnique({ where: { qr_token_hash: hash }, include: INCLUYE_SALIDA });
    return s ? salidaBruta(s) : null;
  }

  async autorizarSalida(id: string, usuarioId: string, ahora: Date): Promise<Result<SalidaAutorizada, DomainError>> {
    return this.enTransaccion(async (tx) => {
      const [s] = await tx.$queryRaw<{ numero: string; estado: string; vale_retiro_id: string | null; escaneada: boolean }[]>`
        SELECT "numero", "estado"::text AS "estado", "vale_retiro_id", "porteria_escaneado_en" IS NOT NULL AS "escaneada"
        FROM "orden_salida" WHERE "id" = ${id}::uuid FOR UPDATE`;
      if (!s) return rechazar('NO_ENCONTRADO', 'La orden de salida no existe');
      if (s.escaneada) return rechazar('QR_UTILIZADO', `La orden ${s.numero} ya salió por portería: no se puede usar dos veces`);
      // La validación de portería y la entrega quedan en el mismo cambio (el disparador exige CARGADO)
      await tx.$executeRaw`
        UPDATE "orden_salida" SET "porteria_escaneado_en" = ${ahora}, "porteria_usuario_id" = ${usuarioId}::uuid, "estado" = 'ENTREGADO', "actualizado_en" = now()
        WHERE "id" = ${id}::uuid`;
      const lineas = await tx.ordenSalidaLinea.findMany({
        where: { orden_salida_id: id },
        select: { id: true, factura_linea_id: true, cantidad_base: true, factura_linea: { select: { producto_id: true, bodega_id: true, kit_linea_padre_id: true } } },
      });
      const padres = new Set<string>();
      for (const l of lineas) {
        const q = l.cantidad_base.toString();
        await tx.ordenSalidaLinea.update({ where: { id: l.id }, data: { cantidad_entregada_base: q } });
        // Sale del físico y de la custodia: nunca más de lo que hay en custodia (RF-15)
        const n = await tx.$executeRaw`
          UPDATE "inventario_saldo" SET "custodia" = "custodia" - ${q}::numeric, "fisico" = "fisico" - ${q}::numeric, "actualizado_en" = now()
          WHERE "producto_id" = ${l.factura_linea.producto_id}::uuid AND "bodega_id" = ${l.factura_linea.bodega_id}::uuid AND "custodia" >= ${q}::numeric`;
        if (n !== 1) rechazar('CUSTODIA_EXCEDIDA', 'El saldo en custodia de la bodega no alcanza: revise la conciliación');
        await tx.$executeRaw`UPDATE "custodia_saldo" SET "cantidad_entregada" = "cantidad_entregada" + ${q}::numeric, "actualizado_en" = now() WHERE "factura_linea_id" = ${l.factura_linea_id}::uuid`;
        await tx.$executeRaw`UPDATE "factura_linea" SET "cantidad_entregada_base" = "cantidad_entregada_base" + ${q}::numeric WHERE "id" = ${l.factura_linea_id}::uuid`;
        const custodia = await tx.custodiaSaldo.findUniqueOrThrow({ where: { factura_linea_id: l.factura_linea_id }, select: { id: true } });
        await tx.movimientoCustodia.create({ data: { custodia_saldo_id: custodia.id, tipo: 'RETIRO', cantidad: q, vale_retiro_id: s.vale_retiro_id, usuario_id: usuarioId } });
        if (l.factura_linea.kit_linea_padre_id) padres.add(l.factura_linea.kit_linea_padre_id);
      }
      // Un kit se da por entregado en la proporción de su componente menos entregado
      for (const p of padres) {
        await tx.$executeRaw`
          UPDATE "factura_linea" k SET "cantidad_entregada_base" = (
            SELECT LEAST(k."cantidad_base", floor(min(c."cantidad_entregada_base" * k."cantidad_base" / c."cantidad_base") * 10000) / 10000)
            FROM "factura_linea" c WHERE c."kit_linea_padre_id" = k."id")
          WHERE k."id" = ${p}::uuid`;
      }
      return { numero: s.numero, entregadoEn: ahora.toISOString() };
    });
  }

  // — Custodia —

  private async pendientesSql(where: Prisma.Sql) {
    return this.db.$queryRaw<
      {
        factura_linea_id: string;
        factura_id: string;
        producto_id: string;
        sku: string;
        nombre: string;
        unidad: string;
        bodega_id: string;
        bodega: string;
        facturada: Prisma.Decimal;
        entregada: Prisma.Decimal;
        cancelada: Prisma.Decimal;
        en_proceso: Prisma.Decimal;
      }[]
    >`
      SELECT cs."factura_linea_id", fl."factura_id", cs."producto_id", p."sku", p."nombre", u."codigo" AS "unidad", b."id" AS "bodega_id", b."nombre" AS "bodega",
        cs."cantidad_facturada" AS "facturada", cs."cantidad_entregada" AS "entregada", cs."cantidad_cancelada" AS "cancelada",
        nh_custodia_comprometida(cs."factura_linea_id") AS "en_proceso"
      FROM "custodia_saldo" cs
      JOIN "factura_linea" fl ON fl."id" = cs."factura_linea_id"
      JOIN "producto" p ON p."id" = cs."producto_id"
      JOIN "unidad_medida" u ON u."id" = p."unidad_base_id"
      JOIN "bodega" b ON b."id" = cs."bodega_id"
      ${where}
      ORDER BY fl."factura_id", fl."linea"`;
  }

  async estadoCustodia(clienteId: string, hoy: string, diasAlerta: number, a: Alcance): Promise<EstadoCustodia | null> {
    const c = await this.db.cliente.findUnique({
      where: { id: clienteId },
      include: {
        tercero: { select: { razon_social: true, numero_identificacion: true, dv: true } },
        persona_autorizadas: { where: { estado: 'ACTIVO' }, orderBy: { nombre: 'asc' } },
      },
    });
    if (!c) return null;
    const sedes = a.sucursales ? Prisma.sql`AND f."sucursal_id" = ANY(${[...a.sucursales]}::uuid[])` : Prisma.empty;
    const lineas = await this.pendientesSql(Prisma.sql`
      JOIN "factura" f ON f."id" = fl."factura_id"
      WHERE cs."cliente_id" = ${clienteId}::uuid AND f."estado" = 'EMITIDA' ${sedes}
        AND cs."cantidad_entregada" + cs."cantidad_cancelada" < cs."cantidad_facturada"`);
    const ids = [...new Set(lineas.map((l) => l.factura_id))];
    const facturas = ids.length
      ? await this.db.factura.findMany({
          where: { id: { in: ids } },
          select: {
            id: true, prefijo: true, numero: true, fecha_emision: true, fecha_contable: true,
            vale_retiros: { select: { id: true, numero: true, creado_en: true, persona_autorizada: { select: { nombre: true } } }, orderBy: { creado_en: 'desc' } },
          },
          orderBy: { fecha_emision: 'asc' },
        })
      : [];
    return {
      cliente: { id: c.id, razonSocial: c.tercero.razon_social, identificacion: identificacion(c.tercero.numero_identificacion, c.tercero.dv) },
      diasAlerta,
      autorizados: c.persona_autorizadas.map((p) => ({ id: p.id, nombre: p.nombre, identificacion: p.numero_identificacion, cargo: p.cargo })),
      facturas: facturas.map((f) => {
        const dias = diasEntre(fecha(f.fecha_contable), hoy);
        return {
          id: f.id,
          documento: documento(f),
          fechaEmision: f.fecha_emision.toISOString(),
          dias,
          alerta: dias >= diasAlerta,
          vales: f.vale_retiros.map((v) => ({ id: v.id, numero: v.numero, creadoEn: v.creado_en.toISOString(), persona: v.persona_autorizada.nombre })),
          lineas: lineas
            .filter((l) => l.factura_id === f.id)
            .map((l) => ({
              facturaLineaId: l.factura_linea_id,
              sku: l.sku,
              nombre: l.nombre,
              unidad: l.unidad,
              bodega: { id: l.bodega_id, nombre: l.bodega },
              facturada: l.facturada.toString(),
              entregada: l.entregada.toString(),
              cancelada: l.cancelada.toString(),
              enProceso: l.en_proceso.toString(),
              pendiente: dec(l.facturada.toString()).minus(dec(l.entregada.toString())).minus(dec(l.cancelada.toString())).minus(dec(l.en_proceso.toString())).toString(),
            })),
        };
      }),
    };
  }

  async facturaCustodia(facturaId: string): Promise<FacturaCustodia | null> {
    const f = await this.db.factura.findUnique({ where: { id: facturaId }, select: { id: true, prefijo: true, numero: true, estado: true, cliente_id: true, sucursal_id: true } });
    if (!f) return null;
    const lineas = await this.pendientesSql(Prisma.sql`WHERE fl."factura_id" = ${facturaId}::uuid`);
    return {
      id: f.id,
      documento: documento(f),
      estado: f.estado,
      clienteId: f.cliente_id,
      sucursalId: f.sucursal_id,
      pendientes: new Map(
        lineas.map((l) => [
          l.factura_linea_id,
          {
            sku: l.sku,
            bodegaId: l.bodega_id,
            productoId: l.producto_id,
            pendiente: dec(l.facturada.toString()).minus(dec(l.entregada.toString())).minus(dec(l.cancelada.toString())).minus(dec(l.en_proceso.toString())).toString(),
          },
        ]),
      ),
    };
  }

  async persona(id: string) {
    const p = await this.db.personaAutorizada.findUnique({ where: { id }, select: { id: true, cliente_id: true, estado: true, nombre: true } });
    return p ? { id: p.id, clienteId: p.cliente_id, activa: p.estado === 'ACTIVO', nombre: p.nombre } : null;
  }

  async emitirVale(v: {
    facturaId: string;
    bodegaId: string;
    personaId: string;
    emitidoPorId: string;
    firmaTrazo: string | null;
    firmaFisica: boolean;
    observaciones: string | null;
    lineas: readonly { facturaLineaId: string; productoId: string; cantidad: string }[];
  }): Promise<Result<ValeEmitido, DomainError>> {
    return this.enTransaccion(async (tx) => {
      const [{ n }] = await tx.$queryRaw<[{ n: bigint }]>`SELECT nextval('vale_retiro_seq') AS n`;
      const vale = await tx.valeRetiro.create({
        data: {
          numero: numeroDocumento('VR', n),
          factura_id: v.facturaId,
          persona_autorizada_id: v.personaId,
          emitido_por_id: v.emitidoPorId,
          firma_trazo: v.firmaTrazo,
          firma_fisica: v.firmaFisica,
          identificacion_verificada: true,
          observaciones: v.observaciones,
        },
        select: { id: true, numero: true },
      });
      const [{ a }] = await tx.$queryRaw<[{ a: bigint }]>`SELECT nextval('orden_alistamiento_seq') AS a`;
      // El disparador de las líneas bloquea la custodia y rechaza lo que exceda el pendiente
      const orden = await tx.ordenAlistamiento.create({
        data: {
          numero: `AL-${String(a).padStart(6, '0')}`,
          factura_id: v.facturaId,
          bodega_id: v.bodegaId,
          vale_retiro_id: vale.id,
          orden_alistamiento_lineas: { create: v.lineas.map((l) => ({ factura_linea_id: l.facturaLineaId, producto_id: l.productoId, cantidad_base: l.cantidad })) },
        },
        select: { numero: true, bodega: { select: { nombre: true } } },
      });
      return { id: vale.id, numero: vale.numero, alistamiento: { numero: orden.numero, bodega: orden.bodega.nombre } };
    });
  }

  async vale(id: string): Promise<(ValeDetalle & { sucursalId: string }) | null> {
    const v = await this.db.valeRetiro.findUnique({
      where: { id },
      include: {
        factura: { select: { id: true, prefijo: true, numero: true, fecha_emision: true, sucursal_id: true, cliente: { select: { tercero: { select: { razon_social: true, numero_identificacion: true, dv: true } } } } } },
        persona_autorizada: true,
        emitido_por: { select: { nombre_completo: true } },
        orden_salida: { select: { id: true, numero: true, estado: true } },
        orden_alistamiento: {
          include: {
            bodega: { select: { nombre: true } },
            orden_alistamiento_lineas: {
              include: { producto: { select: { sku: true, nombre: true, unidad_base: { select: { codigo: true } } } } },
              orderBy: { id: 'asc' },
            },
          },
        },
      },
    });
    if (!v?.orden_alistamiento) return null;
    const lineasIds = v.orden_alistamiento.orden_alistamiento_lineas.map((l) => l.factura_linea_id);
    const saldos = await this.pendientesSql(Prisma.sql`WHERE cs."factura_linea_id" = ANY(${lineasIds}::uuid[])`);
    const t = v.factura.cliente.tercero;
    return {
      id: v.id,
      numero: v.numero,
      creadoEn: v.creado_en.toISOString(),
      factura: { id: v.factura.id, documento: documento(v.factura), fechaEmision: v.factura.fecha_emision.toISOString() },
      cliente: { razonSocial: t.razon_social, identificacion: identificacion(t.numero_identificacion, t.dv) },
      persona: { nombre: v.persona_autorizada.nombre, identificacion: v.persona_autorizada.numero_identificacion, cargo: v.persona_autorizada.cargo },
      firmaTrazo: v.firma_trazo,
      firmaFisica: v.firma_fisica,
      emitidoPor: v.emitido_por.nombre_completo,
      bodega: v.orden_alistamiento.bodega.nombre,
      observaciones: v.observaciones,
      lineas: v.orden_alistamiento.orden_alistamiento_lineas.map((l) => {
        const s = saldos.find((x) => x.factura_linea_id === l.factura_linea_id);
        // Lo que queda en custodia sin comprometer (este vale ya cuenta como en proceso o entregado)
        const pendienteDespues = s ? dec(s.facturada.toString()).minus(dec(s.entregada.toString())).minus(dec(s.cancelada.toString())).minus(dec(s.en_proceso.toString())) : dec(0);
        return { sku: l.producto.sku, nombre: l.producto.nombre, unidad: l.producto.unidad_base.codigo, cantidad: l.cantidad_base.toString(), pendienteDespues: pendienteDespues.toString() };
      }),
      alistamiento: { numero: v.orden_alistamiento.numero, estado: v.orden_alistamiento.estado },
      salida: v.orden_salida ? { id: v.orden_salida.id, numero: v.orden_salida.numero, estado: v.orden_salida.estado as EstadoOrdenSalida } : null,
      sucursalId: v.factura.sucursal_id,
    };
  }

  async antiguedad(a: Alcance, hoy: string, diasAlerta: number): Promise<AntiguedadCustodia> {
    const sedes = a.sucursales ? Prisma.sql`AND f."sucursal_id" = ANY(${[...a.sucursales]}::uuid[])` : Prisma.empty;
    const filas = await this.db.$queryRaw<
      { cliente_id: string; razon_social: string; factura_id: string; prefijo: string; numero: bigint; fecha_emision: Date; fecha_contable: Date; lineas: bigint; unidades: Prisma.Decimal }[]
    >`
      SELECT c."id" AS "cliente_id", t."razon_social", f."id" AS "factura_id", f."prefijo", f."numero", f."fecha_emision", f."fecha_contable",
        count(*) AS "lineas", sum(cs."cantidad_facturada" - cs."cantidad_entregada" - cs."cantidad_cancelada") AS "unidades"
      FROM "custodia_saldo" cs
      JOIN "factura_linea" fl ON fl."id" = cs."factura_linea_id"
      JOIN "factura" f ON f."id" = fl."factura_id"
      JOIN "cliente" c ON c."id" = cs."cliente_id"
      JOIN "tercero" t ON t."id" = c."tercero_id"
      JOIN "bodega" b ON b."id" = cs."bodega_id"
      WHERE f."estado" = 'EMITIDA' AND b."estado" = 'ACTIVO' AND cs."cantidad_entregada" + cs."cantidad_cancelada" < cs."cantidad_facturada" ${sedes}
      GROUP BY c."id", t."razon_social", f."id"
      ORDER BY f."fecha_contable" ASC
      LIMIT 300`;
    return {
      diasAlerta,
      elementos: filas.map((x) => {
        const dias = diasEntre(fecha(x.fecha_contable), hoy);
        return {
          cliente: { id: x.cliente_id, razonSocial: x.razon_social },
          factura: { id: x.factura_id, documento: `${x.prefijo}${x.numero}`, fechaEmision: x.fecha_emision.toISOString() },
          dias,
          alerta: dias >= diasAlerta,
          lineas: Number(x.lineas),
          unidades: x.unidades.toString(),
        };
      }),
    };
  }

  async conciliacion(f: FiltroConciliacionValidado, a: Alcance): Promise<ConciliacionCustodia> {
    // Solo bodegas en operación: las inactivas no se cuentan ni se despachan
    const cond: Prisma.Sql[] = [Prisma.sql`(s."custodia" <> 0 OR d."pendiente" IS NOT NULL)`, Prisma.sql`b."estado" = 'ACTIVO'`];
    if (f.bodegaId) cond.push(Prisma.sql`s."bodega_id" = ${f.bodegaId}::uuid`);
    if (a.sucursales) cond.push(Prisma.sql`b."sucursal_id" = ANY(${[...a.sucursales]}::uuid[])`);
    const filas = await this.db.$queryRaw<
      {
        producto_id: string; sku: string; nombre: string; bodega_id: string; bodega: string;
        fisico: Prisma.Decimal; disponible: Prisma.Decimal; reservado: Prisma.Decimal; custodia: Prisma.Decimal; documentos: Prisma.Decimal;
      }[]
    >`
      SELECT s."producto_id", p."sku", p."nombre", s."bodega_id", b."nombre" AS "bodega", s."fisico", s."disponible", s."reservado", s."custodia",
        COALESCE(d."pendiente", 0) AS "documentos"
      FROM "inventario_saldo" s
      JOIN "producto" p ON p."id" = s."producto_id"
      JOIN "bodega" b ON b."id" = s."bodega_id"
      LEFT JOIN (
        SELECT "producto_id", "bodega_id", sum("cantidad_facturada" - "cantidad_entregada" - "cantidad_cancelada") AS "pendiente"
        FROM "custodia_saldo" GROUP BY 1, 2) d ON d."producto_id" = s."producto_id" AND d."bodega_id" = s."bodega_id"
      WHERE ${Prisma.join(cond, ' AND ')}
      ORDER BY b."nombre", p."sku"
      LIMIT 1000`;
    const todas = filas.map((x) => {
      const diferencia = dec(x.custodia.toString()).minus(dec(x.documentos.toString()));
      const cuadraFisico = dec(x.fisico.toString()).equals(dec(x.disponible.toString()).plus(dec(x.reservado.toString())).plus(dec(x.custodia.toString())));
      return {
        producto: { id: x.producto_id, sku: x.sku, nombre: x.nombre },
        bodega: { id: x.bodega_id, nombre: x.bodega },
        fisico: x.fisico.toString(),
        disponible: x.disponible.toString(),
        reservado: x.reservado.toString(),
        custodia: x.custodia.toString(),
        custodiaDocumentos: x.documentos.toString(),
        diferencia: diferencia.toString(),
        cuadra: diferencia.isZero() && cuadraFisico,
      };
    });
    const elegidas = f.soloDescuadres ? todas.filter((x) => !x.cuadra) : todas;
    return { filas: elegidas, productos: todas.length, descuadres: todas.filter((x) => !x.cuadra).length };
  }

  async diasAlerta(): Promise<unknown> {
    return (await this.db.parametroSistema.findUnique({ where: { clave: 'custodia.dias_alerta' } }))?.valor;
  }
}