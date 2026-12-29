import { Injectable } from '@nestjs/common';
import { Prisma } from '@nohemi/db';
import type { FiltroCotizacionesValidado, OpcionesCotizacion, PreventaDeCotizacion, TipoIdentificacion } from '@nohemi/contracts';
import { type DomainError, type Result, domainError, err, formatoNit, ok } from '@nohemi/domain-core';
import { traducirErrorBaseDatos } from '../../../comun/errores/errores-base-datos';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import { RechazoTransaccion } from '../../inventario/infraestructura/motor-kardex';
import { codigoTicket, type EstadoGuardado, numeroCotizacion } from '../dominio/cotizaciones';
import type {
  CabeceraCotizacion, ConversionGuardar, CotizacionRef, CotizacionesRepositorio, DetalleCotizacionBruto, EmisionGuardar, FilaReporteBruta,
  LineaCotizacionGuardar,
} from '../aplicacion/puertos-cotizaciones';

type Tx = Prisma.TransactionClient;

/** Ejecuta en transacción traduciendo los errores de la base de datos y los rechazos de dominio. */
async function enTransaccion<T>(prisma: PrismaService, fn: (tx: Tx) => Promise<T>): Promise<Result<T, DomainError>> {
  try {
    return ok(await prisma.cliente.$transaction(fn));
  } catch (e) {
    if (e instanceof RechazoTransaccion) return err(e.error);
    const traducido = traducirErrorBaseDatos(e);
    if (traducido) return err(traducido);
    throw e;
  }
}

const fecha = (d: Date) => d.toISOString().slice(0, 10);

const datosCabecera = (c: CabeceraCotizacion) => ({
  cliente_id: c.clienteId,
  direccion_id: c.direccionId,
  sucursal_id: c.sucursalId,
  lista_precio_id: c.listaPrecioId,
  vigencia_dias: c.vigenciaDias,
  vigente_hasta: new Date(`${c.vigenteHasta}T00:00:00Z`),
  condiciones: c.condiciones,
  observaciones: c.observaciones,
  valor_flete: c.valorFlete,
  subtotal: c.subtotal,
  impuestos: c.impuestos,
  total: c.total,
});

const datosLinea = (l: LineaCotizacionGuardar) => ({
  orden: l.orden,
  producto_id: l.productoId,
  producto_unidad_id: l.productoUnidadId,
  bodega_id: l.bodegaId,
  cantidad: l.cantidad,
  cantidad_base: l.cantidadBase,
  precio_lista: l.precioLista,
  descuento_volumen_pct: l.descuentoVolumenPct,
  descuento_pct: l.descuentoManualPct,
  precio_unitario: l.precioUnitario,
  iva_pct: l.ivaPct,
  subtotal: l.subtotal,
  iva: l.iva,
  total: l.total,
});

/** Lo reservado vuelve al disponible (en orden de producto y bodega: sin interbloqueos). */
async function devolverDisponible(tx: Tx, items: readonly { productoId: string; bodegaId: string; cantidad: string }[]) {
  const ordenados = [...items].filter((i) => Number(i.cantidad) > 0).sort((a, b) => (a.productoId + a.bodegaId < b.productoId + b.bodegaId ? -1 : 1));
  for (const i of ordenados) {
    await tx.$executeRaw`
      UPDATE "inventario_saldo" SET "reservado" = "reservado" - ${i.cantidad}::numeric, "disponible" = "disponible" + ${i.cantidad}::numeric, "actualizado_en" = now()
      WHERE "producto_id" = ${i.productoId}::uuid AND "bodega_id" = ${i.bodegaId}::uuid`;
  }
}

/** Libera la reserva completa de las líneas: saldo de inventario y la línea. */
async function liberar(tx: Tx, items: readonly { lineaId: string; productoId: string; bodegaId: string; cantidad: string }[]) {
  await devolverDisponible(tx, items);
  for (const i of items) {
    await tx.$executeRaw`
      UPDATE "cotizacion_linea" SET "cantidad_reservada_base" = "cantidad_reservada_base" - ${i.cantidad}::numeric WHERE "id" = ${i.lineaId}::uuid`;
  }
}

/** Bodega predeterminada para reservas de líneas sin bodega: la de mostrador que factura. */
const bodegaReserva = Prisma.sql`
  coalesce(l."bodega_id", (
    SELECT b."id" FROM "bodega" b
    WHERE b."sucursal_id" = c."sucursal_id" AND b."estado" = 'ACTIVO' AND NOT b."es_virtual" AND (b."permite_facturacion" OR b."permite_despacho")
    ORDER BY (b."tipo" = 'MOSTRADOR' AND b."permite_facturacion") DESC, b."codigo" LIMIT 1))`;

@Injectable()
export class PrismaCotizacionesRepositorio implements CotizacionesRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  async parametros(): Promise<{ vigenciaDias: unknown; reservaHorasMax: unknown; vigenciaPreventaHoras: unknown }> {
    const filas = await this.prisma.cliente.parametroSistema.findMany({
      where: { clave: { in: ['ventas.vigencia_cotizacion_dias', 'ventas.reserva_cotizacion_horas_max', 'ventas.vigencia_preventa_horas'] } },
    });
    const v = (k: string) => filas.find((f) => f.clave === k)?.valor ?? null;
    return { vigenciaDias: v('ventas.vigencia_cotizacion_dias'), reservaHorasMax: v('ventas.reserva_cotizacion_horas_max'), vigenciaPreventaHoras: v('ventas.vigencia_preventa_horas') };
  }

  async sedes(sucursales: readonly string[] | null): Promise<OpcionesCotizacion['sucursales']> {
    const filas = await this.prisma.cliente.sucursal.findMany({
      where: { estado: 'ACTIVO', ...(sucursales ? { id: { in: [...sucursales] } } : {}) },
      include: {
        bodegas: {
          where: { estado: 'ACTIVO', es_virtual: false, OR: [{ permite_facturacion: true }, { permite_despacho: true }] },
          orderBy: { codigo: 'asc' },
        },
      },
      orderBy: { nombre: 'asc' },
    });
    return filas.map((s) => {
      const predeterminada = s.bodegas.find((b) => b.tipo === 'MOSTRADOR' && b.permite_facturacion) ?? s.bodegas[0];
      return { id: s.id, nombre: s.nombre, bodegas: s.bodegas.map((b) => ({ id: b.id, nombre: b.nombre, predeterminada: b.id === predeterminada?.id })) };
    });
  }

  async vendedores(): Promise<OpcionesCotizacion['vendedores']> {
    const filas = await this.prisma.cliente.usuario.findMany({
      where: { estado: 'ACTIVO', cotizacions: { some: {} } },
      select: { id: true, nombre_completo: true },
      orderBy: { nombre_completo: 'asc' },
    });
    return filas.map((u) => ({ id: u.id, nombre: u.nombre_completo }));
  }

  async obraActivaDe(clienteId: string, direccionId: string): Promise<boolean> {
    return (await this.prisma.cliente.clienteDireccion.count({ where: { id: direccionId, cliente_id: clienteId, estado: 'ACTIVO' } })) > 0;
  }

  async crear(c: CabeceraCotizacion, lineas: readonly LineaCotizacionGuardar[], vendedorId: string) {
    return this.prisma.cliente.$transaction(async (tx) => {
      const [{ n }] = await tx.$queryRaw<[{ n: bigint }]>`SELECT nextval('cotizacion_numero_seq') AS n`;
      const numero = numeroCotizacion(n);
      const cot = await tx.cotizacion.create({
        data: { numero, vendedor_id: vendedorId, ...datosCabecera(c), cotizacion_lineas: { create: lineas.map(datosLinea) } },
        select: { id: true },
      });
      return { id: cot.id, numero };
    });
  }

  async referencia(id: string): Promise<CotizacionRef | null> {
    const c = await this.prisma.cliente.cotizacion.findUnique({
      where: { id },
      include: {
        cotizacion_lineas: {
          include: { producto: { select: { sku: true, nombre: true, es_kit: true } }, producto_unidad: { include: { unidad: { select: { codigo: true } } } } },
          orderBy: { orden: 'asc' },
        },
      },
    });
    if (!c) return null;
    return {
      id: c.id,
      numero: c.numero,
      estado: c.estado as EstadoGuardado,
      vendedorId: c.vendedor_id,
      clienteId: c.cliente_id,
      sucursalId: c.sucursal_id,
      direccionId: c.direccion_id,
      vigenciaDias: c.vigencia_dias,
      vigenteHasta: fecha(c.vigente_hasta),
      reservaHasta: c.reserva_hasta,
      condiciones: c.condiciones,
      observaciones: c.observaciones,
      valorFlete: c.valor_flete.toString(),
      lineas: c.cotizacion_lineas.map((l) => ({
        id: l.id,
        orden: l.orden,
        productoId: l.producto_id,
        productoUnidadId: l.producto_unidad_id,
        sku: l.producto.sku,
        nombre: l.producto.nombre,
        unidad: l.producto_unidad.unidad.codigo,
        esKit: l.producto.es_kit,
        factor: l.producto_unidad.factor_a_base.toString(),
        bodegaId: l.bodega_id,
        cantidad: l.cantidad.toString(),
        cantidadBase: l.cantidad_base.toString(),
        convertidaBase: l.cantidad_convertida_base.toString(),
        reservadaBase: l.cantidad_reservada_base.toString(),
        precioLista: l.precio_lista.toString(),
        descuentoVolumenPct: l.descuento_volumen_pct.toString(),
        descuentoManualPct: l.descuento_pct.toString(),
        precioUnitario: l.precio_unitario.toString(),
        ivaPct: l.iva_pct.toString(),
      })),
    };
  }

  actualizarBorrador(id: string, c: CabeceraCotizacion, lineas: readonly LineaCotizacionGuardar[]) {
    return enTransaccion(this.prisma, async (tx) => {
      await tx.cotizacion.update({ where: { id }, data: datosCabecera(c) });
      await tx.cotizacionLinea.deleteMany({ where: { cotizacion_id: id } });
      await tx.cotizacionLinea.createMany({ data: lineas.map((l) => ({ cotizacion_id: id, ...datosLinea(l) })) });
    });
  }

  emitir(id: string, e: EmisionGuardar) {
    return enTransaccion(this.prisma, async (tx) => {
      // Precios de hoy mientras sigue en borrador; luego, el estado
      for (const l of e.lineas) await tx.cotizacionLinea.update({ where: { id: l.id }, data: datosLinea(l) });
      const [cab] = await tx.$queryRaw<{ estado: string }[]>`SELECT "estado" FROM "cotizacion" WHERE "id" = ${id}::uuid FOR UPDATE`;
      if (cab?.estado !== 'BORRADOR') throw new RechazoTransaccion(domainError('TRANSICION_INVALIDA', 'La cotización ya no está en borrador'));
      await tx.cotizacion.update({
        where: { id },
        data: {
          ...e.totales,
          lista_precio_id: e.listaPrecioId,
          estado: 'EMITIDA',
          emitida_en: e.emitidaEn,
          vigente_hasta: new Date(`${e.vigenteHasta}T00:00:00Z`),
          reserva_hasta: e.reservaHasta,
          aprobacion_id: e.aprobacionId,
        },
      });
      // Reserva: de disponible a reservado; si no alcanza, nada se emite
      const ordenadas = [...e.reservas].sort((a, b) => (a.productoId + a.bodegaId < b.productoId + b.bodegaId ? -1 : 1));
      for (const r of ordenadas) {
        const n = await tx.$executeRaw`
          UPDATE "inventario_saldo" SET "disponible" = "disponible" - ${r.cantidadBase}::numeric, "reservado" = "reservado" + ${r.cantidadBase}::numeric, "actualizado_en" = now()
          WHERE "producto_id" = ${r.productoId}::uuid AND "bodega_id" = ${r.bodegaId}::uuid AND "disponible" >= ${r.cantidadBase}::numeric AND NOT "bloqueado_venta"`;
        if (n === 0) {
          const [p] = await tx.$queryRaw<{ sku: string; disponible: Prisma.Decimal | null; bodega: string }[]>`
            SELECT p."sku", s."disponible", b."nombre" AS "bodega" FROM "producto" p
            CROSS JOIN "bodega" b LEFT JOIN "inventario_saldo" s ON s."producto_id" = p."id" AND s."bodega_id" = b."id"
            WHERE p."id" = ${r.productoId}::uuid AND b."id" = ${r.bodegaId}::uuid`;
          throw new RechazoTransaccion(
            domainError('STOCK_INSUFICIENTE', `No hay disponible para reservar ${p?.sku ?? ''} en ${p?.bodega ?? 'la bodega'}: hay ${p?.disponible?.toString() ?? '0'} y se piden ${r.cantidadBase}`, {
              sku: p?.sku ?? null,
            }),
          );
        }
        await tx.cotizacionLinea.update({ where: { id: r.lineaId }, data: { cantidad_reservada_base: r.cantidadBase } });
      }
    });
  }

  anular(id: string, d: { motivo: string; usuarioId: string; en: Date }) {
    return enTransaccion(this.prisma, async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "cotizacion" WHERE "id" = ${id}::uuid FOR UPDATE`;
      const reservadas = await tx.$queryRaw<{ linea_id: string; producto_id: string; bodega_id: string; cantidad: Prisma.Decimal }[]>`
        SELECT l."id" AS "linea_id", l."producto_id", ${bodegaReserva} AS "bodega_id", l."cantidad_reservada_base" AS "cantidad"
        FROM "cotizacion_linea" l JOIN "cotizacion" c ON c."id" = l."cotizacion_id"
        WHERE l."cotizacion_id" = ${id}::uuid AND l."cantidad_reservada_base" > 0`;
      await liberar(tx, reservadas.map((r) => ({ lineaId: r.linea_id, productoId: r.producto_id, bodegaId: r.bodega_id, cantidad: r.cantidad.toString() })));
      await tx.cotizacion.update({ where: { id }, data: { estado: 'ANULADA', anulada_en: d.en, anulada_por_id: d.usuarioId, motivo_anulacion: d.motivo } });
    });
  }

  async registrarEnvio(id: string, en: Date): Promise<void> {
    await this.prisma.cliente.cotizacion.update({ where: { id }, data: { enviada_en: en } });
  }

  async listar(f: FiltroCotizacionesValidado, alcance: { vendedorId: string | null; sucursales: readonly string[] | null }, hoy: string, porPagina: number) {
    const cond: Prisma.Sql[] = [];
    if (alcance.vendedorId) cond.push(Prisma.sql`c."vendedor_id" = ${alcance.vendedorId}::uuid`);
    if (alcance.sucursales) cond.push(Prisma.sql`c."sucursal_id" = ANY(${[...alcance.sucursales]}::uuid[])`);
    const vigente = Prisma.sql`c."vigente_hasta" >= ${hoy}::date`;
    switch (f.estado) {
      case 'TODAS':
        break;
      case 'ABIERTAS':
        cond.push(Prisma.sql`c."estado" IN ('EMITIDA', 'CONVERTIDA_PARCIAL') AND ${vigente}`);
        break;
      case 'VENCIDA':
        cond.push(Prisma.sql`c."estado" IN ('EMITIDA', 'CONVERTIDA_PARCIAL') AND c."vigente_hasta" < ${hoy}::date`);
        break;
      case 'EMITIDA':
      case 'CONVERTIDA_PARCIAL':
        cond.push(Prisma.sql`c."estado" = ${f.estado}::"EstadoCotizacion" AND ${vigente}`);
        break;
      default:
        cond.push(Prisma.sql`c."estado" = ${f.estado}::"EstadoCotizacion"`);
    }
    if (f.desde) cond.push(Prisma.sql`c."creado_en" >= ${f.desde}::date`);
    if (f.hasta) cond.push(Prisma.sql`c."creado_en" < ${f.hasta}::date + 1`);
    const q = f.q?.trim();
    if (q) {
      const texto = q.replace(/[\\%_]/g, '\\$&');
      const documento = q.replace(/[.\s-]/g, '').toUpperCase().replace(/[\\%_]/g, '\\$&');
      cond.push(Prisma.sql`(c."numero" ILIKE '%' || ${texto} || '%'
        OR nh_normalizar_busqueda(t."razon_social") LIKE '%' || nh_normalizar_busqueda(${texto}) || '%'
        OR (${documento} <> '' AND t."numero_identificacion" LIKE ${documento} || '%'))`);
    }
    const donde = cond.length ? Prisma.sql`WHERE ${Prisma.join(cond, ' AND ')}` : Prisma.empty;
    const desde = Prisma.sql`
      FROM "cotizacion" c
      JOIN "cliente" cl ON cl."id" = c."cliente_id"
      JOIN "tercero" t ON t."id" = cl."tercero_id"
      JOIN "usuario" u ON u."id" = c."vendedor_id"
      JOIN "sucursal" s ON s."id" = c."sucursal_id"
      LEFT JOIN "cliente_direccion" d ON d."id" = c."direccion_id"
      ${donde}`;
    const [{ total }] = await this.prisma.cliente.$queryRaw<[{ total: bigint }]>`SELECT count(*) AS "total" ${desde}`;
    const filas = await this.prisma.cliente.$queryRaw<
      {
        id: string;
        numero: string;
        estado: EstadoGuardado;
        cliente_id: string;
        razon_social: string;
        numero_identificacion: string;
        dv: string | null;
        obra: string | null;
        vendedor_id: string;
        vendedor: string;
        sucursal: string;
        creado_en: Date;
        emitida_en: Date | null;
        vigente_hasta: Date;
        total: Prisma.Decimal;
        reservada: boolean;
        convertido_pct: Prisma.Decimal | null;
      }[]
    >`
      SELECT c."id", c."numero", c."estado", cl."id" AS "cliente_id", t."razon_social", t."numero_identificacion", t."dv",
        d."nombre_obra" AS "obra", u."id" AS "vendedor_id", u."nombre_completo" AS "vendedor", s."nombre" AS "sucursal",
        c."creado_en", c."emitida_en", c."vigente_hasta", c."total",
        (c."reserva_hasta" > now() AND EXISTS (SELECT 1 FROM "cotizacion_linea" x WHERE x."cotizacion_id" = c."id" AND x."cantidad_reservada_base" > 0)) AS "reservada",
        (SELECT CASE WHEN sum(x."total") > 0 THEN sum(x."total" * x."cantidad_convertida_base" / x."cantidad_base") * 100 / sum(x."total") END
           FROM "cotizacion_linea" x WHERE x."cotizacion_id" = c."id") AS "convertido_pct"
      ${desde}
      ORDER BY c."creado_en" DESC, c."numero" DESC
      LIMIT ${porPagina} OFFSET ${(f.pagina - 1) * porPagina}`;
    return {
      total: Number(total),
      filas: filas.map((x) => ({
        id: x.id,
        numero: x.numero,
        estadoGuardado: x.estado,
        cliente: { id: x.cliente_id, razonSocial: x.razon_social, identificacion: formatoNit(x.numero_identificacion, x.dv) },
        obra: x.obra,
        vendedor: { id: x.vendedor_id, nombre: x.vendedor },
        sucursal: x.sucursal,
        creadoEn: x.creado_en.toISOString(),
        emitidaEn: x.emitida_en?.toISOString() ?? null,
        vigenteHasta: fecha(x.vigente_hasta),
        total: x.total.toFixed(2),
        reservada: x.reservada,
        convertidoPct: x.convertido_pct ? Math.round(Number(x.convertido_pct)) : 0,
      })),
    };
  }

  async detalle(id: string): Promise<DetalleCotizacionBruto | null> {
    const c = await this.prisma.cliente.cotizacion.findUnique({
      where: { id },
      include: {
        cliente: { include: { tercero: true } },
        direccion: true,
        vendedor: { select: { id: true, nombre_completo: true } },
        sucursal: { select: { id: true, nombre: true, direccion: true, ciudad: true } },
        lista_precio: { select: { id: true, nombre: true } },
        aprobacion: { include: { aprobador: { select: { nombre_completo: true } } } },
        anulada_por: { select: { nombre_completo: true } },
        cotizacion_lineas: {
          include: {
            producto: { select: { sku: true, nombre: true, unidad_base: { select: { codigo: true } } } },
            producto_unidad: { include: { unidad: { select: { codigo: true } } } },
            bodega: { select: { id: true, nombre: true } },
          },
          orderBy: { orden: 'asc' },
        },
        preventas: {
          include: { vendedor: { select: { nombre_completo: true } }, factura: { select: { prefijo: true, numero: true } } },
          orderBy: { creado_en: 'asc' },
        },
      },
    });
    if (!c) return null;
    const t = c.cliente.tercero;
    const preventas: PreventaDeCotizacion[] = c.preventas.map((p) => ({
      id: p.id,
      codigoTicket: p.codigo_ticket,
      estado: p.estado,
      creadoEn: p.creado_en.toISOString(),
      expiraEn: p.expira_en.toISOString(),
      total: p.total_estimado.toFixed(2),
      vendedor: p.vendedor.nombre_completo,
      factura: p.factura ? `${p.factura.prefijo}-${p.factura.numero.toString()}` : null,
    }));
    return {
      id: c.id,
      numero: c.numero,
      estado: c.estado as EstadoGuardado,
      cliente: {
        id: c.cliente.id,
        razonSocial: t.razon_social,
        tipoIdentificacion: t.tipo_identificacion as TipoIdentificacion,
        numeroIdentificacion: t.numero_identificacion,
        dv: t.dv,
        email: t.email,
        telefono: t.telefono,
        direccion: t.direccion,
        ciudad: t.ciudad,
        plazoDias: c.cliente.plazo_dias,
        cupo: c.cliente.cupo_credito.toString(),
        diasGracia: c.cliente.dias_gracia,
        bloqueoMotivo: c.cliente.bloqueado_mora ? c.cliente.bloqueo_motivo : null,
        activo: c.cliente.estado === 'ACTIVO',
      },
      obra: c.direccion
        ? { id: c.direccion.id, nombreObra: c.direccion.nombre_obra, direccion: c.direccion.direccion, ciudad: c.direccion.ciudad, contacto: c.direccion.contacto, telefono: c.direccion.telefono }
        : null,
      vendedor: { id: c.vendedor.id, nombre: c.vendedor.nombre_completo },
      sucursal: c.sucursal,
      lista: c.lista_precio,
      vigenciaDias: c.vigencia_dias,
      vigenteHasta: fecha(c.vigente_hasta),
      creadoEn: c.creado_en.toISOString(),
      emitidaEn: c.emitida_en?.toISOString() ?? null,
      reservaHasta: c.reserva_hasta?.toISOString() ?? null,
      condiciones: c.condiciones,
      observaciones: c.observaciones,
      valorFlete: c.valor_flete.toFixed(2),
      subtotal: c.subtotal.toFixed(2),
      impuestos: c.impuestos.toFixed(2),
      total: c.total.toFixed(2),
      lineas: c.cotizacion_lineas.map((l) => ({
        id: l.id,
        orden: l.orden,
        productoId: l.producto_id,
        productoUnidadId: l.producto_unidad_id,
        sku: l.producto.sku,
        nombre: l.producto.nombre,
        unidad: l.producto_unidad.unidad.codigo,
        unidadBase: l.producto.unidad_base.codigo,
        factor: l.producto_unidad.factor_a_base.toString(),
        cantidad: l.cantidad.toString(),
        cantidadBase: l.cantidad_base.toString(),
        bodega: l.bodega,
        precioLista: l.precio_lista.toString(),
        descuentoVolumenPct: l.descuento_volumen_pct.toFixed(2),
        descuentoManualPct: l.descuento_pct.toFixed(2),
        precioUnitario: l.precio_unitario.toString(),
        ivaPct: l.iva_pct.toFixed(2),
        subtotal: l.subtotal.toFixed(2),
        iva: l.iva.toFixed(2),
        total: l.total.toFixed(2),
        convertidaBase: l.cantidad_convertida_base.toString(),
        reservadaBase: l.cantidad_reservada_base.toString(),
      })),
      aprobacion: c.aprobacion ? { aprobador: c.aprobacion.aprobador.nombre_completo, en: (c.aprobacion.consumida_en ?? c.aprobacion.emitida_en).toISOString() } : null,
      enviadaEn: c.enviada_en?.toISOString() ?? null,
      anulacion: c.anulada_en && c.motivo_anulacion ? { motivo: c.motivo_anulacion, en: c.anulada_en.toISOString(), por: c.anulada_por?.nombre_completo ?? '—' } : null,
      preventas,
    };
  }

  async disponibles(pares: readonly { productoId: string; bodegaId: string }[]): Promise<Map<string, string>> {
    if (pares.length === 0) return new Map();
    const filas = await this.prisma.cliente.inventarioSaldo.findMany({
      where: { OR: pares.map((p) => ({ producto_id: p.productoId, bodega_id: p.bodegaId })) },
      select: { producto_id: true, bodega_id: true, disponible: true },
    });
    return new Map(filas.map((f) => [`${f.producto_id}|${f.bodega_id}`, f.disponible.toString()]));
  }

  convertir(id: string, c: ConversionGuardar, nuevoEstado: 'CONVERTIDA' | 'CONVERTIDA_PARCIAL') {
    return enTransaccion(this.prisma, async (tx) => {
      const [cab] = await tx.$queryRaw<{ estado: string }[]>`SELECT "estado" FROM "cotizacion" WHERE "id" = ${id}::uuid FOR UPDATE`;
      if (cab?.estado !== 'EMITIDA' && cab?.estado !== 'CONVERTIDA_PARCIAL') {
        throw new RechazoTransaccion(domainError('TRANSICION_INVALIDA', 'La cotización ya no admite conversiones'));
      }
      // Bodega donde quedó la reserva de cada línea (la elegida o la de mostrador de la sede)
      const reservas = await tx.$queryRaw<{ linea_id: string; producto_id: string; bodega_id: string }[]>`
        SELECT l."id" AS "linea_id", l."producto_id", ${bodegaReserva} AS "bodega_id"
        FROM "cotizacion_linea" l JOIN "cotizacion" c ON c."id" = l."cotizacion_id"
        WHERE l."id" = ANY(${c.lineas.map((l) => l.lineaId)}::uuid[])`;
      const bodegaDe = new Map(reservas.map((r) => [r.linea_id, r.bodega_id]));
      // Lo convertido solo avanza si sigue habiendo pendiente (otra conversión pudo ganar la carrera);
      // la reserva de esas unidades se libera en la misma sentencia
      for (const l of c.lineas) {
        const n = await tx.$executeRaw`
          UPDATE "cotizacion_linea"
          SET "cantidad_convertida_base" = "cantidad_convertida_base" + ${l.cantidadBase}::numeric,
              "cantidad_reservada_base" = "cantidad_reservada_base" - ${l.liberarBase}::numeric
          WHERE "id" = ${l.lineaId}::uuid AND "cotizacion_id" = ${id}::uuid AND "cantidad_convertida_base" + ${l.cantidadBase}::numeric <= "cantidad_base"
            AND "cantidad_reservada_base" >= ${l.liberarBase}::numeric`;
        if (n === 0) throw new RechazoTransaccion(domainError('VERSION_DESACTUALIZADA', 'Otra persona convirtió parte de esta cotización: recargue y vuelva a intentar'));
      }
      // La preventa se cobra contra el disponible: lo reservado de esas unidades vuelve a él
      await devolverDisponible(
        tx,
        c.lineas.map((l) => ({ productoId: l.productoId, bodegaId: bodegaDe.get(l.lineaId) ?? l.bodegaId, cantidad: l.liberarBase })),
      );
      const [{ n }] = await tx.$queryRaw<[{ n: bigint }]>`SELECT nextval('preventa_ticket_seq') AS n`;
      const ticket = codigoTicket(n);
      const p = await tx.preventa.create({
        data: {
          codigo_ticket: ticket,
          cliente_id: c.preventa.clienteId,
          vendedor_id: c.preventa.vendedorId,
          sucursal_id: c.preventa.sucursalId,
          terminal_id: c.preventa.terminalId,
          cotizacion_id: id,
          expira_en: c.preventa.expiraEn,
          subtotal: c.preventa.subtotal,
          impuestos: c.preventa.impuestos,
          total_estimado: c.preventa.total,
          preventa_lineas: {
            create: c.lineas.map((l) => ({
              orden: l.orden,
              producto_id: l.productoId,
              producto_unidad_id: l.productoUnidadId,
              bodega_id: l.bodegaId,
              cantidad: l.cantidad,
              cantidad_base: l.cantidadBase,
              precio_lista: l.precioLista,
              descuento_volumen_pct: l.descuentoVolumenPct,
              precio_unitario: l.precioUnitario,
              descuento_pct: l.descuentoPct,
              iva_pct: l.ivaPct,
              subtotal: l.subtotal,
              iva: l.iva,
              total: l.total,
            })),
          },
        },
        select: { id: true },
      });
      await tx.cotizacion.update({ where: { id }, data: { estado: nuevoEstado } });
      return { id: p.id, codigoTicket: ticket };
    });
  }

  async liberarReservasVencidas(ahora: Date): Promise<number> {
    return this.prisma.cliente.$transaction(async (tx) => {
      // Una sola instancia libera a la vez; las demás siguen de largo
      const [{ tomado }] = await tx.$queryRaw<[{ tomado: boolean }]>`SELECT pg_try_advisory_xact_lock(hashtext('nh_liberar_reservas_cotizacion')) AS "tomado"`;
      if (!tomado) return 0;
      const filas = await tx.$queryRaw<{ cotizacion_id: string; linea_id: string; producto_id: string; bodega_id: string; cantidad: Prisma.Decimal }[]>`
        SELECT c."id" AS "cotizacion_id", l."id" AS "linea_id", l."producto_id", ${bodegaReserva} AS "bodega_id", l."cantidad_reservada_base" AS "cantidad"
        FROM "cotizacion" c JOIN "cotizacion_linea" l ON l."cotizacion_id" = c."id"
        WHERE c."reserva_hasta" <= ${ahora} AND l."cantidad_reservada_base" > 0
        FOR UPDATE OF c, l SKIP LOCKED`;
      await liberar(tx, filas.map((f) => ({ lineaId: f.linea_id, productoId: f.producto_id, bodegaId: f.bodega_id, cantidad: f.cantidad.toString() })));
      return new Set(filas.map((f) => f.cotizacion_id)).size;
    });
  }

  async reporteConversion(desde: string, hasta: string, vendedorId: string | null, hoy: string, zona: string, inactivos: boolean): Promise<FilaReporteBruta[]> {
    const filtroVendedor = vendedorId ? Prisma.sql`AND c."vendedor_id" = ${vendedorId}::uuid` : Prisma.empty;
    const filtroActivos = inactivos ? Prisma.empty : Prisma.sql`AND u."estado" = 'ACTIVO'`;
    const filas = await this.prisma.cliente.$queryRaw<
      { vendedor_id: string; vendedor: string; emitidas: bigint; convertidas: bigint; parciales: bigint; vencidas: bigint; anuladas: bigint; valor_cotizado: Prisma.Decimal; valor_convertido: Prisma.Decimal }[]
    >`
      SELECT u."id" AS "vendedor_id", u."nombre_completo" AS "vendedor",
        count(*) AS "emitidas",
        count(*) FILTER (WHERE c."estado" = 'CONVERTIDA') AS "convertidas",
        count(*) FILTER (WHERE c."estado" = 'CONVERTIDA_PARCIAL') AS "parciales",
        count(*) FILTER (WHERE c."estado" = 'EMITIDA' AND c."vigente_hasta" < ${hoy}::date) AS "vencidas",
        count(*) FILTER (WHERE c."estado" = 'ANULADA') AS "anuladas",
        coalesce(sum(v."cotizado") FILTER (WHERE c."estado" <> 'ANULADA'), 0) AS "valor_cotizado",
        coalesce(sum(v."convertido"), 0) AS "valor_convertido"
      FROM "cotizacion" c
      JOIN "usuario" u ON u."id" = c."vendedor_id"
      CROSS JOIN LATERAL (
        SELECT sum(l."total") AS "cotizado", sum(l."total" * l."cantidad_convertida_base" / l."cantidad_base") AS "convertido"
        FROM "cotizacion_linea" l WHERE l."cotizacion_id" = c."id"
      ) v
      WHERE c."emitida_en" IS NOT NULL
        AND (c."emitida_en" AT TIME ZONE ${zona})::date BETWEEN ${desde}::date AND ${hasta}::date
        ${filtroVendedor}
        ${filtroActivos}
      GROUP BY u."id", u."nombre_completo"
      ORDER BY u."nombre_completo"`;
    return filas.map((f) => ({
      vendedorId: f.vendedor_id,
      vendedor: f.vendedor,
      emitidas: Number(f.emitidas),
      convertidas: Number(f.convertidas),
      parciales: Number(f.parciales),
      vencidas: Number(f.vencidas),
      anuladas: Number(f.anuladas),
      valorCotizado: f.valor_cotizado.toString(),
      valorConvertido: f.valor_convertido.toString(),
    }));
  }
}