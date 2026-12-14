import { Injectable } from '@nestjs/common';
import { Prisma } from '@nohemi/db';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import type { FilaReposicion, ParametrosStockValidados, ReposicionRepositorio } from '../aplicacion/puertos';

const escaparLike = (t: string) => t.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Parámetros de stock por bodega y datos para alertas y sugerencias de compra. */
@Injectable()
export class PrismaReposicionRepositorio implements ReposicionRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  async producto(id: string): Promise<{ unidadBase: { codigo: string; decimales: number } } | null> {
    const p = await this.prisma.cliente.producto.findUnique({ where: { id }, select: { unidad_base: { select: { codigo: true, decimales: true } } } });
    return p ? { unidadBase: p.unidad_base } : null;
  }

  async parametrosProducto(productoId: string) {
    const [bodegas, saldos] = await Promise.all([
      this.prisma.cliente.bodega.findMany({
        where: { estado: 'ACTIVO', es_virtual: false, sucursal: { estado: 'ACTIVO' } },
        select: { id: true, codigo: true, nombre: true, sucursal_id: true, sucursal: { select: { nombre: true } } },
        orderBy: [{ sucursal: { nombre: 'asc' } }, { codigo: 'asc' }],
      }),
      this.prisma.cliente.inventarioSaldo.findMany({
        where: { producto_id: productoId },
        select: { bodega_id: true, stock_minimo: true, stock_maximo: true, dias_reposicion: true, disponible: true, fisico: true },
      }),
    ]);
    const porBodega = new Map(saldos.map((s) => [s.bodega_id, s]));
    return bodegas.map((b) => {
      const s = porBodega.get(b.id);
      return {
        bodega: { id: b.id, codigo: b.codigo, nombre: b.nombre, sucursal: b.sucursal.nombre, sucursalId: b.sucursal_id },
        stockMinimo: s?.stock_minimo.toString() ?? '0',
        stockMaximo: s?.stock_maximo.toString() ?? '0',
        diasReposicion: s?.dias_reposicion ?? 0,
        disponible: s?.disponible.toString() ?? '0',
        fisico: s?.fisico.toString() ?? '0',
      };
    });
  }

  async guardarParametros(productoId: string, bodegaId: string, p: ParametrosStockValidados): Promise<ParametrosStockValidados | null> {
    return this.prisma.cliente.$transaction(async (tx) => {
      const anterior = await tx.inventarioSaldo.findUnique({
        where: { producto_id_bodega_id: { producto_id: productoId, bodega_id: bodegaId } },
        select: { stock_minimo: true, stock_maximo: true, dias_reposicion: true },
      });
      // Sin movimientos aún: la fila de saldo nace con los parámetros (existencias en cero)
      await tx.inventarioSaldo.upsert({
        where: { producto_id_bodega_id: { producto_id: productoId, bodega_id: bodegaId } },
        create: { producto_id: productoId, bodega_id: bodegaId, stock_minimo: p.stockMinimo, stock_maximo: p.stockMaximo, dias_reposicion: p.diasReposicion },
        update: { stock_minimo: p.stockMinimo, stock_maximo: p.stockMaximo, dias_reposicion: p.diasReposicion },
      });
      return anterior
        ? { stockMinimo: anterior.stock_minimo.toString(), stockMaximo: anterior.stock_maximo.toString(), diasReposicion: anterior.dias_reposicion }
        : null;
    });
  }

  async parametrizadas(f: { bodegaId?: string | undefined; categoriaId?: string | undefined; q?: string | undefined }, diasHistoria: number): Promise<FilaReposicion[]> {
    const condiciones: Prisma.Sql[] = [
      Prisma.sql`(s."stock_minimo" > 0 OR s."stock_maximo" > 0 OR s."dias_reposicion" > 0)`,
      Prisma.sql`p."estado" <> 'INACTIVO'`,
      Prisma.sql`p."es_kit" = false`,
      Prisma.sql`b."estado" = 'ACTIVO'`,
    ];
    if (f.bodegaId) condiciones.push(Prisma.sql`s."bodega_id" = ${f.bodegaId}::uuid`);
    if (f.categoriaId) {
      condiciones.push(Prisma.sql`p."categoria_id" IN (
        WITH RECURSIVE arbol AS (
          SELECT "id" FROM "categoria" WHERE "id" = ${f.categoriaId}::uuid
          UNION ALL SELECT c."id" FROM "categoria" c JOIN arbol a ON c."padre_id" = a."id")
        SELECT "id" FROM arbol)`);
    }
    const q = f.q?.trim();
    if (q) {
      const terminos = q.split(/\s+/).slice(0, 8).map((t) => Prisma.sql`p."texto_busqueda" LIKE '%' || nh_normalizar_busqueda(${escaparLike(t)}) || '%'`);
      condiciones.push(Prisma.sql`(upper(p."sku") = upper(${q}) OR (${Prisma.join(terminos, ' AND ')}))`);
    }
    const filas = await this.prisma.cliente.$queryRaw<
      {
        producto_id: string;
        sku: string;
        nombre: string;
        unidad: string;
        decimales: number;
        marca: string | null;
        categoria: string;
        cpp: Prisma.Decimal;
        costo_ultimo: Prisma.Decimal;
        bodega_id: string;
        bodega_codigo: string;
        bodega_nombre: string;
        fisico: Prisma.Decimal;
        disponible: Prisma.Decimal;
        stock_minimo: Prisma.Decimal;
        stock_maximo: Prisma.Decimal;
        dias_reposicion: number;
        salidas: Prisma.Decimal;
        empaque_codigo: string | null;
        empaque_factor: Prisma.Decimal | null;
      }[]
    >`
      SELECT s."producto_id", p."sku", p."nombre", u."codigo" AS "unidad", u."decimales", m."nombre" AS "marca", c."nombre" AS "categoria",
             p."cpp", p."costo_ultimo", s."bodega_id", b."codigo" AS "bodega_codigo", b."nombre" AS "bodega_nombre",
             s."fisico", s."disponible", s."stock_minimo", s."stock_maximo", s."dias_reposicion",
             COALESCE((
               SELECT sum(k."cantidad") FROM "kardex_movimiento" k
               WHERE k."producto_id" = s."producto_id" AND k."bodega_id" = s."bodega_id"
                 AND k."tipo" IN ('SALIDA_VENTA', 'SALIDA_MERMA_CORTE')
                 AND k."fecha_contable" > current_date - ${diasHistoria}::int
             ), 0) AS "salidas",
             e."codigo" AS "empaque_codigo", e."factor_a_base" AS "empaque_factor"
      FROM "inventario_saldo" s
      JOIN "producto" p ON p."id" = s."producto_id"
      JOIN "unidad_medida" u ON u."id" = p."unidad_base_id"
      JOIN "categoria" c ON c."id" = p."categoria_id"
      LEFT JOIN "marca" m ON m."id" = p."marca_id"
      JOIN "bodega" b ON b."id" = s."bodega_id"
      LEFT JOIN LATERAL (
        SELECT um."codigo", pu."factor_a_base" FROM "producto_unidad" pu JOIN "unidad_medida" um ON um."id" = pu."unidad_id"
        WHERE pu."producto_id" = p."id" AND pu."estado" = 'ACTIVO' AND pu."es_compra"
          AND pu."factor_a_base" > 1 AND pu."factor_a_base" = trunc(pu."factor_a_base")
        ORDER BY pu."factor_a_base" DESC LIMIT 1
      ) e ON true
      WHERE ${Prisma.join(condiciones, ' AND ')}
      ORDER BY p."nombre", b."codigo"
      LIMIT 2000`;
    return filas.map((f) => ({
      producto: {
        id: f.producto_id,
        sku: f.sku,
        nombre: f.nombre,
        unidadBase: f.unidad,
        decimales: f.decimales,
        marca: f.marca,
        categoria: f.categoria,
        cpp: f.cpp.toString(),
        costoUltimo: f.costo_ultimo.toString(),
      },
      bodega: { id: f.bodega_id, codigo: f.bodega_codigo, nombre: f.bodega_nombre },
      fisico: f.fisico.toString(),
      disponible: f.disponible.toString(),
      stockMinimo: f.stock_minimo.toString(),
      stockMaximo: f.stock_maximo.toString(),
      diasReposicion: f.dias_reposicion,
      salidasPeriodo: f.salidas.toString(),
      // Las órdenes de compra llegan en el Hito 2.3
      porRecibir: '0',
      empaqueCompra: f.empaque_codigo && f.empaque_factor ? { codigo: f.empaque_codigo, factor: f.empaque_factor.toString() } : null,
    }));
  }
}