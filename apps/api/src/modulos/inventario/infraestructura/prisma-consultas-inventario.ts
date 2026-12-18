import { Injectable } from '@nestjs/common';
import type { BodegaRef, ListaBodegas, TipoMovimientoKardex } from '@nohemi/contracts';
import { Prisma } from '@nohemi/db';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import type { ConsultasInventario, FilaExistencia, FilaKardex, FiltroExistenciasValidado, FiltroKardexValidado } from '../aplicacion/puertos';

interface FilaSaldoSql {
  producto_id: string;
  sku: string;
  nombre: string;
  unidad: string;
  decimales: number;
  controla_serie: boolean;
  cpp: Prisma.Decimal;
  bodega_id: string;
  bodega_codigo: string;
  bodega_nombre: string;
  fisico: Prisma.Decimal;
  disponible: Prisma.Decimal;
  reservado: Prisma.Decimal;
  custodia: Prisma.Decimal;
  bloqueado_venta: boolean;
}

const SELECT_SALDO = Prisma.sql`
  SELECT s."producto_id", p."sku", p."nombre", u."codigo" AS "unidad", u."decimales", p."controla_serie", p."cpp",
         s."bodega_id", b."codigo" AS "bodega_codigo", b."nombre" AS "bodega_nombre",
         s."fisico", s."disponible", s."reservado", s."custodia", s."bloqueado_venta"
  FROM "inventario_saldo" s
  JOIN "producto" p ON p."id" = s."producto_id"
  JOIN "unidad_medida" u ON u."id" = p."unidad_base_id"
  JOIN "bodega" b ON b."id" = s."bodega_id"`;

/** Escapa comodines de LIKE en lo que escribe el usuario. */
const escaparLike = (t: string) => t.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Consultas de existencias y Kardex (solo lectura). */
@Injectable()
export class PrismaConsultasInventario implements ConsultasInventario {
  constructor(private readonly prisma: PrismaService) {}

  async bodegas(): Promise<ListaBodegas> {
    const filas = await this.prisma.cliente.bodega.findMany({
      where: { estado: 'ACTIVO', sucursal: { estado: 'ACTIVO' } },
      select: {
        id: true,
        codigo: true,
        nombre: true,
        tipo: true,
        es_virtual: true,
        permite_facturacion: true,
        permite_recepcion: true,
        sucursal_id: true,
        sucursal: { select: { nombre: true } },
      },
      orderBy: [{ sucursal: { nombre: 'asc' } }, { es_virtual: 'asc' }, { codigo: 'asc' }],
    });
    return filas.map((b) => ({
      id: b.id,
      codigo: b.codigo,
      nombre: b.nombre,
      sucursal: b.sucursal.nombre,
      sucursalId: b.sucursal_id,
      tipo: b.tipo,
      esVirtual: b.es_virtual,
      permiteFacturacion: b.permite_facturacion,
      permiteRecepcion: b.permite_recepcion,
    }));
  }

  async bodega(id: string): Promise<(BodegaRef & { sucursalId: string; esVirtual: boolean }) | null> {
    const b = await this.prisma.cliente.bodega.findFirst({
      where: { id, estado: 'ACTIVO', sucursal: { estado: 'ACTIVO' } },
      select: { id: true, codigo: true, nombre: true, sucursal_id: true, es_virtual: true },
    });
    return b ? { id: b.id, codigo: b.codigo, nombre: b.nombre, sucursalId: b.sucursal_id, esVirtual: b.es_virtual } : null;
  }

  private filtro(f: FiltroExistenciasValidado): Prisma.Sql {
    const condiciones: Prisma.Sql[] = [Prisma.sql`p."es_kit" = false`];
    if (f.conSaldo) condiciones.push(Prisma.sql`s."fisico" > 0`);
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
    return Prisma.sql`WHERE ${Prisma.join(condiciones, ' AND ')}`;
  }

  private async conPresentaciones(filas: FilaSaldoSql[]): Promise<FilaExistencia[]> {
    const ids = [...new Set(filas.map((f) => f.producto_id))];
    const presentaciones = ids.length
      ? await this.prisma.cliente.productoUnidad.findMany({
          where: { producto_id: { in: ids }, estado: 'ACTIVO' },
          select: { producto_id: true, factor_a_base: true, unidad: { select: { codigo: true } } },
        })
      : [];
    return filas.map((f) => ({
      producto: { id: f.producto_id, sku: f.sku, nombre: f.nombre, unidadBase: { codigo: f.unidad, decimales: f.decimales }, controlaSerie: f.controla_serie },
      bodega: { id: f.bodega_id, codigo: f.bodega_codigo, nombre: f.bodega_nombre },
      fisico: f.fisico.toString(),
      disponible: f.disponible.toString(),
      reservado: f.reservado.toString(),
      custodia: f.custodia.toString(),
      bloqueado: f.bloqueado_venta,
      cpp: f.cpp.toString(),
      presentaciones: presentaciones.filter((p) => p.producto_id === f.producto_id).map((p) => ({ codigo: p.unidad.codigo, factor: p.factor_a_base.toString() })),
    }));
  }

  async existencias(f: FiltroExistenciasValidado): Promise<{ filas: FilaExistencia[]; hayMas: boolean; valorTotal: string }> {
    const donde = this.filtro(f);
    const [filas, total] = await Promise.all([
      this.prisma.cliente.$queryRaw<FilaSaldoSql[]>`${SELECT_SALDO} ${donde} ORDER BY p."nombre", p."sku", b."codigo" LIMIT ${f.limite + 1} OFFSET ${f.desde}`,
      this.prisma.cliente.$queryRaw<{ valor: Prisma.Decimal | null }[]>`
        SELECT round(sum(s."fisico" * p."cpp"), 2) AS "valor"
        FROM "inventario_saldo" s JOIN "producto" p ON p."id" = s."producto_id" ${donde}`,
    ]);
    return {
      filas: await this.conPresentaciones(filas.slice(0, f.limite)),
      hayMas: filas.length > f.limite,
      valorTotal: (total[0]?.valor ?? new Prisma.Decimal(0)).toString(),
    };
  }

  async existenciasProducto(productoId: string): Promise<{ filas: FilaExistencia[]; cpp: string; unidadBase: string } | null> {
    const p = await this.prisma.cliente.producto.findUnique({ where: { id: productoId }, select: { cpp: true, unidad_base: { select: { codigo: true } } } });
    if (!p) return null;
    const filas = await this.prisma.cliente.$queryRaw<FilaSaldoSql[]>`
      ${SELECT_SALDO} WHERE s."producto_id" = ${productoId}::uuid AND (s."fisico" > 0 OR EXISTS (
        SELECT 1 FROM "kardex_movimiento" k WHERE k."producto_id" = s."producto_id" AND k."bodega_id" = s."bodega_id"))
      ORDER BY b."codigo"`;
    return { filas: await this.conPresentaciones(filas), cpp: p.cpp.toString(), unidadBase: p.unidad_base.codigo };
  }

  async productoKardex(id: string): Promise<{ id: string; sku: string; nombre: string; unidadBase: string } | null> {
    const p = await this.prisma.cliente.producto.findUnique({ where: { id }, select: { id: true, sku: true, nombre: true, unidad_base: { select: { codigo: true } } } });
    return p ? { id: p.id, sku: p.sku, nombre: p.nombre, unidadBase: p.unidad_base.codigo } : null;
  }

  async kardex(f: FiltroKardexValidado): Promise<FilaKardex[]> {
    const condiciones: Prisma.Sql[] = [Prisma.sql`k."producto_id" = ${f.productoId}::uuid`];
    if (f.bodegaId) condiciones.push(Prisma.sql`k."bodega_id" = ${f.bodegaId}::uuid`);
    if (f.desde) condiciones.push(Prisma.sql`k."fecha_contable" >= ${f.desde}::date`);
    if (f.hasta) condiciones.push(Prisma.sql`k."fecha_contable" <= ${f.hasta}::date`);
    if (f.antesDe) condiciones.push(Prisma.sql`k."id" < ${f.antesDe}::bigint`);
    const filas = await this.prisma.cliente.$queryRaw<
      {
        id: bigint;
        creado_en: Date;
        fecha_contable: Date;
        bodega_id: string;
        bodega_codigo: string;
        bodega_nombre: string;
        tipo: TipoMovimientoKardex;
        naturaleza: 'ENTRADA' | 'SALIDA';
        cantidad: Prisma.Decimal;
        saldo_anterior: Prisma.Decimal;
        saldo_nuevo: Prisma.Decimal;
        costo_unitario: Prisma.Decimal;
        costo_total: Prisma.Decimal;
        cpp_anterior: Prisma.Decimal;
        cpp_nuevo: Prisma.Decimal;
        documento_tipo: string;
        documento_id: string;
        documento_numero: string;
        usuario: string;
      }[]
    >`
      SELECT k."id", k."creado_en", k."fecha_contable", k."bodega_id", b."codigo" AS "bodega_codigo", b."nombre" AS "bodega_nombre",
             k."tipo", k."naturaleza", k."cantidad", k."saldo_anterior", k."saldo_nuevo", k."costo_unitario", k."costo_total",
             k."cpp_anterior", k."cpp_nuevo", k."documento_tipo", k."documento_id", k."documento_numero", u."nombre_completo" AS "usuario"
      FROM "kardex_movimiento" k
      JOIN "bodega" b ON b."id" = k."bodega_id"
      JOIN "usuario" u ON u."id" = k."usuario_id"
      WHERE ${Prisma.join(condiciones, ' AND ')}
      ORDER BY k."id" DESC
      LIMIT ${f.limite + 1}`;
    return filas.map((k) => ({
      id: k.id.toString(),
      fecha: k.creado_en.toISOString(),
      fechaContable: k.fecha_contable.toISOString().slice(0, 10),
      bodega: { id: k.bodega_id, codigo: k.bodega_codigo, nombre: k.bodega_nombre },
      tipo: k.tipo,
      naturaleza: k.naturaleza,
      cantidad: k.cantidad.toString(),
      saldoAnterior: k.saldo_anterior.toString(),
      saldoNuevo: k.saldo_nuevo.toString(),
      documento: { tipo: k.documento_tipo, id: k.documento_id, numero: k.documento_numero },
      usuario: k.usuario,
      costoUnitario: k.costo_unitario.toString(),
      costoTotal: k.costo_total.toString(),
      cppAnterior: k.cpp_anterior.toString(),
      cppNuevo: k.cpp_nuevo.toString(),
    }));
  }
}