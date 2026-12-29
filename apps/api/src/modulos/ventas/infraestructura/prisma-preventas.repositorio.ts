import { Injectable } from '@nestjs/common';
import { Prisma } from '@nohemi/db';
import type { EstadoPreventa, FiltroPreventasValidado, PreventaResumen } from '@nohemi/contracts';
import { type DomainError, type Result, domainError, err, formatoNit, ok } from '@nohemi/domain-core';
import { traducirErrorBaseDatos } from '../../../comun/errores/errores-base-datos';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import type { PreventaBruta, PreventaNueva, PreventaRef, PreventasRepositorio } from '../aplicacion/puertos-preventas';
import { codigoTicket } from '../dominio/cotizaciones';
import { type Existencia, clavePar } from '../dominio/preventas';

type Resumen = Omit<PreventaResumen, 'estado'> & { estado: EstadoPreventa };

@Injectable()
export class PrismaPreventasRepositorio implements PreventasRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  async existencias(pares: readonly { productoId: string; bodegaId: string }[]): Promise<Map<string, Existencia>> {
    if (pares.length === 0) return new Map();
    const filas = await this.prisma.cliente.$queryRaw<{ producto_id: string; bodega_id: string; disponible: Prisma.Decimal; bloqueado: boolean }[]>`
      WITH pares AS (
        SELECT DISTINCT * FROM unnest(${pares.map((p) => p.productoId)}::uuid[], ${pares.map((p) => p.bodegaId)}::uuid[]) AS x("producto_id", "bodega_id"))
      SELECT p."producto_id", p."bodega_id",
        CASE WHEN pr."es_kit" THEN (
          -- Un kit alcanza para tantas unidades como permita su componente más escaso
          SELECT COALESCE(min(floor(COALESCE(ks."disponible", 0) / k."cantidad_base")), 0)
          FROM "kit_componente" k
          LEFT JOIN "inventario_saldo" ks ON ks."producto_id" = k."componente_id" AND ks."bodega_id" = p."bodega_id"
          WHERE k."kit_id" = p."producto_id")
        ELSE COALESCE(s."disponible", 0) END AS "disponible",
        CASE WHEN pr."es_kit" THEN EXISTS (
          SELECT 1 FROM "kit_componente" k
          JOIN "inventario_saldo" ks ON ks."producto_id" = k."componente_id" AND ks."bodega_id" = p."bodega_id"
          WHERE k."kit_id" = p."producto_id" AND ks."bloqueado_venta")
        ELSE COALESCE(s."bloqueado_venta", false) END AS "bloqueado"
      FROM pares p
      JOIN "producto" pr ON pr."id" = p."producto_id"
      LEFT JOIN "inventario_saldo" s ON s."producto_id" = p."producto_id" AND s."bodega_id" = p."bodega_id"`;
    return new Map(filas.map((f) => [clavePar(f.producto_id, f.bodega_id), { disponible: f.disponible.toString(), bloqueado: f.bloqueado }]));
  }

  async sucursalDeTerminal(terminalId: string): Promise<string | null> {
    const t = await this.prisma.cliente.terminal.findUnique({ where: { id: terminalId }, select: { sucursal_id: true } });
    return t?.sucursal_id ?? null;
  }

  async crear(p: PreventaNueva): Promise<Result<{ id: string; codigoTicket: string }, DomainError>> {
    try {
      return ok(
        await this.prisma.cliente.$transaction(async (tx) => {
          const [{ n }] = await tx.$queryRaw<[{ n: bigint }]>`SELECT nextval('preventa_ticket_seq') AS n`;
          const ticket = codigoTicket(n);
          const creada = await tx.preventa.create({
            data: {
              codigo_ticket: ticket,
              cliente_id: p.clienteId,
              vendedor_id: p.vendedorId,
              sucursal_id: p.sucursalId,
              terminal_id: p.terminalId,
              expira_en: p.expiraEn,
              subtotal: p.subtotal,
              impuestos: p.impuestos,
              total_estimado: p.total,
              observaciones: p.observaciones,
              aprobacion_id: p.aprobacionId,
              preventa_lineas: {
                create: p.lineas.map((l) => ({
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
                })),
              },
            },
            select: { id: true },
          });
          return { id: creada.id, codigoTicket: ticket };
        }),
      );
    } catch (e) {
      const traducido = traducirErrorBaseDatos(e);
      if (traducido) return err(traducido);
      throw e;
    }
  }

  async referencia(id: string): Promise<PreventaRef | null> {
    const p = await this.prisma.cliente.preventa.findUnique({
      where: { id },
      select: { id: true, codigo_ticket: true, estado: true, vendedor_id: true, sucursal_id: true, expira_en: true, total_estimado: true },
    });
    return p
      ? { id: p.id, codigoTicket: p.codigo_ticket, estado: p.estado, vendedorId: p.vendedor_id, sucursalId: p.sucursal_id, expiraEn: p.expira_en, total: p.total_estimado.toFixed(2) }
      : null;
  }

  async idPorTicket(codigo: string): Promise<string | null> {
    const p = await this.prisma.cliente.preventa.findUnique({ where: { codigo_ticket: codigo }, select: { id: true } });
    return p?.id ?? null;
  }

  async listar(f: FiltroPreventasValidado, alcance: { vendedorId: string | null; sucursales: readonly string[] | null }, ahora: Date, porPagina: number) {
    const cond: Prisma.Sql[] = [];
    if (alcance.vendedorId) cond.push(Prisma.sql`p."vendedor_id" = ${alcance.vendedorId}::uuid`);
    if (alcance.sucursales) cond.push(Prisma.sql`p."sucursal_id" = ANY(${[...alcance.sucursales]}::uuid[])`);
    switch (f.estado) {
      case 'TODAS':
        break;
      case 'ABIERTAS':
      case 'ABIERTA':
        cond.push(Prisma.sql`p."estado" = 'ABIERTA' AND p."expira_en" > ${ahora}`);
        break;
      case 'VENCIDA':
        cond.push(Prisma.sql`(p."estado" = 'VENCIDA' OR (p."estado" = 'ABIERTA' AND p."expira_en" <= ${ahora}))`);
        break;
      default:
        cond.push(Prisma.sql`p."estado" = ${f.estado}::"EstadoPreventa"`);
    }
    const q = f.q?.trim();
    if (q) {
      const texto = q.replace(/[\\%_]/g, '\\$&');
      const documento = q.replace(/[.\s-]/g, '').toUpperCase().replace(/[\\%_]/g, '\\$&');
      cond.push(Prisma.sql`(p."codigo_ticket" ILIKE '%' || ${texto} || '%'
        OR nh_normalizar_busqueda(t."razon_social") LIKE '%' || nh_normalizar_busqueda(${texto}) || '%'
        OR nh_normalizar_busqueda(u."nombre_completo") LIKE '%' || nh_normalizar_busqueda(${texto}) || '%'
        OR (${documento} <> '' AND t."numero_identificacion" LIKE ${documento} || '%'))`);
    }
    const donde = cond.length ? Prisma.sql`WHERE ${Prisma.join(cond, ' AND ')}` : Prisma.empty;
    const desde = Prisma.sql`
      FROM "preventa" p
      JOIN "usuario" u ON u."id" = p."vendedor_id"
      JOIN "sucursal" s ON s."id" = p."sucursal_id"
      LEFT JOIN "cliente" cl ON cl."id" = p."cliente_id"
      LEFT JOIN "tercero" t ON t."id" = cl."tercero_id"
      LEFT JOIN "cotizacion" c ON c."id" = p."cotizacion_id"
      ${donde}`;
    const [{ total }] = await this.prisma.cliente.$queryRaw<[{ total: bigint }]>`SELECT count(*) AS "total" ${desde}`;
    const filas = await this.prisma.cliente.$queryRaw<
      {
        id: string;
        codigo_ticket: string;
        estado: EstadoPreventa;
        cliente_id: string | null;
        razon_social: string | null;
        numero_identificacion: string | null;
        dv: string | null;
        vendedor_id: string;
        vendedor: string;
        sucursal_id: string;
        sucursal: string;
        cotizacion_id: string | null;
        cotizacion: string | null;
        lineas: bigint;
        total: Prisma.Decimal;
        creado_en: Date;
        expira_en: Date;
      }[]
    >`
      SELECT p."id", p."codigo_ticket", p."estado", cl."id" AS "cliente_id", t."razon_social", t."numero_identificacion", t."dv",
        u."id" AS "vendedor_id", u."nombre_completo" AS "vendedor", s."id" AS "sucursal_id", s."nombre" AS "sucursal",
        c."id" AS "cotizacion_id", c."numero" AS "cotizacion",
        (SELECT count(*) FROM "preventa_linea" l WHERE l."preventa_id" = p."id") AS "lineas",
        p."total_estimado" AS "total", p."creado_en", p."expira_en"
      ${desde}
      ORDER BY p."creado_en" DESC, p."codigo_ticket" DESC
      LIMIT ${porPagina} OFFSET ${(f.pagina - 1) * porPagina}`;
    return {
      total: Number(total),
      elementos: filas.map(
        (x): Resumen => ({
          id: x.id,
          codigoTicket: x.codigo_ticket,
          estado: x.estado,
          cliente: x.cliente_id ? { id: x.cliente_id, razonSocial: x.razon_social ?? '', identificacion: formatoNit(x.numero_identificacion ?? '', x.dv) } : null,
          vendedor: { id: x.vendedor_id, nombre: x.vendedor },
          sucursal: { id: x.sucursal_id, nombre: x.sucursal },
          cotizacion: x.cotizacion_id ? { id: x.cotizacion_id, numero: x.cotizacion ?? '' } : null,
          lineas: Number(x.lineas),
          total: x.total.toFixed(2),
          creadoEn: x.creado_en.toISOString(),
          expiraEn: x.expira_en.toISOString(),
        }),
      ),
    };
  }

  async detalle(id: string): Promise<PreventaBruta | null> {
    const p = await this.prisma.cliente.preventa.findUnique({
      where: { id },
      include: {
        cliente: { include: { tercero: true } },
        vendedor: { select: { id: true, nombre_completo: true } },
        sucursal: { select: { id: true, nombre: true } },
        cotizacion: { select: { id: true, numero: true } },
        anulada_por: { select: { nombre_completo: true } },
        preventa_lineas: {
          include: {
            producto: { select: { sku: true, nombre: true } },
            producto_unidad: { include: { unidad: { select: { codigo: true } } } },
            bodega: { select: { id: true, nombre: true } },
          },
          orderBy: { orden: 'asc' },
        },
      },
    });
    if (!p) return null;
    const t = p.cliente?.tercero;
    return {
      resumen: {
        id: p.id,
        codigoTicket: p.codigo_ticket,
        estado: p.estado,
        cliente: p.cliente && t ? { id: p.cliente.id, razonSocial: t.razon_social, identificacion: formatoNit(t.numero_identificacion, t.dv) } : null,
        vendedor: { id: p.vendedor.id, nombre: p.vendedor.nombre_completo },
        sucursal: p.sucursal,
        cotizacion: p.cotizacion,
        lineas: p.preventa_lineas.length,
        total: p.total_estimado.toFixed(2),
        creadoEn: p.creado_en.toISOString(),
        expiraEn: p.expira_en.toISOString(),
      },
      vendedorId: p.vendedor_id,
      subtotal: p.subtotal.toFixed(2),
      impuestos: p.impuestos.toFixed(2),
      observaciones: p.observaciones,
      descuentoAutorizado: p.aprobacion_id !== null,
      cobradaEn: p.cobrada_en,
      anulacion:
        p.anulada_en && p.motivo_anulacion ? { en: p.anulada_en, por: p.anulada_por?.nombre_completo ?? '', motivo: p.motivo_anulacion } : null,
      lineas: p.preventa_lineas.map((l) => ({
        id: l.id,
        orden: l.orden,
        productoId: l.producto_id,
        productoUnidadId: l.producto_unidad_id,
        sku: l.producto.sku,
        nombre: l.producto.nombre,
        unidad: l.producto_unidad.unidad.codigo,
        factor: l.producto_unidad.factor_a_base.toString(),
        bodega: l.bodega,
        cantidad: l.cantidad.toString(),
        cantidadBase: l.cantidad_base.toString(),
        precioLista: l.precio_lista.toString(),
        descuentoVolumenPct: l.descuento_volumen_pct.toFixed(2),
        descuentoManualPct: l.descuento_pct.toFixed(2),
        precioUnitario: l.precio_unitario.toString(),
        ivaPct: l.iva_pct.toString(),
        subtotal: l.subtotal.toFixed(2),
        iva: l.iva.toFixed(2),
        total: l.total.toFixed(2),
      })),
    };
  }

  async anular(id: string, usuarioId: string, motivo: string, ahora: Date): Promise<Result<true, DomainError>> {
    const n = await this.prisma.cliente.$executeRaw`
      UPDATE "preventa" SET "estado" = 'ANULADA', "anulada_en" = ${ahora}, "anulada_por_id" = ${usuarioId}::uuid, "motivo_anulacion" = ${motivo}
      WHERE "id" = ${id}::uuid AND "estado" = 'ABIERTA' AND "expira_en" > ${ahora}`;
    return n === 1 ? ok(true) : err(domainError('TRANSICION_INVALIDA', 'La preventa ya no está abierta (se cobró, se anuló o venció)'));
  }

  async vencer(ahora: Date): Promise<number> {
    return this.prisma.cliente.$executeRaw`UPDATE "preventa" SET "estado" = 'VENCIDA' WHERE "estado" = 'ABIERTA' AND "expira_en" <= ${ahora}`;
  }
}