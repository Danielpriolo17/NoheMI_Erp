import { Injectable } from '@nestjs/common';
import { type EstadoProducto, type FiltroProductos, tipoCodigoBarras } from '@nohemi/contracts';
import { Prisma } from '@nohemi/db';
import type { z } from 'zod';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import type { PlanPresentaciones, PresentacionActual, PresentacionEntradaNormalizada } from '../dominio/catalogo';
import type { ContextoValidacion, DatosProducto, FilaProducto, FilaProductoDetalle, ProductosRepositorio } from '../aplicacion/puertos';

interface FilaSql {
  id: string;
  sku: string;
  nombre: string;
  referencia_fabricante: string | null;
  marca_id: string | null;
  marca_nombre: string | null;
  categoria_id: string;
  categoria_nombre: string;
  unidad_codigo: string;
  unidad_decimales: number;
  impuesto_codigo: string | null;
  impuesto_tarifa: string | null;
  codigo_principal: string | null;
  es_kit: boolean;
  controla_serie: boolean;
  estado: EstadoProducto;
  cpp: string;
}

/** Columnas del resumen: el código principal es el de la presentación base, si tiene. */
const SELECT_RESUMEN = Prisma.sql`
  SELECT p."id"::text, p."sku", p."nombre", p."referencia_fabricante",
         m."id"::text AS "marca_id", m."nombre" AS "marca_nombre",
         c."id"::text AS "categoria_id", c."nombre" AS "categoria_nombre",
         u."codigo" AS "unidad_codigo", u."decimales"::int AS "unidad_decimales",
         i."codigo" AS "impuesto_codigo", i."tarifa_pct"::text AS "impuesto_tarifa",
         (SELECT cb."codigo" FROM "public"."codigo_barras" cb
            JOIN "public"."producto_unidad" pu ON pu."id" = cb."producto_unidad_id"
           WHERE cb."producto_id" = p."id"
           ORDER BY (pu."unidad_id" = p."unidad_base_id") DESC, cb."codigo" LIMIT 1) AS "codigo_principal",
         p."es_kit", p."controla_serie", p."estado"::text AS "estado", p."cpp"::text AS "cpp"
    FROM "public"."producto" p
    JOIN "public"."categoria" c ON c."id" = p."categoria_id"
    JOIN "public"."unidad_medida" u ON u."id" = p."unidad_base_id"
    LEFT JOIN "public"."marca" m ON m."id" = p."marca_id"
    LEFT JOIN "public"."impuesto" i ON i."id" = p."impuesto_id"`;

/** Normaliza el texto de un NUMERIC de PostgreSQL ('19.0000' → '19'), igual que Prisma.Decimal. */
const decimal = (v: string) => new Prisma.Decimal(v).toString();

const aResumen = (f: FilaSql): FilaProducto => ({
  id: f.id,
  sku: f.sku,
  nombre: f.nombre,
  referenciaFabricante: f.referencia_fabricante,
  marca: f.marca_id && f.marca_nombre ? { id: f.marca_id, nombre: f.marca_nombre } : null,
  categoria: { id: f.categoria_id, nombre: f.categoria_nombre },
  unidadBase: { codigo: f.unidad_codigo, decimales: f.unidad_decimales },
  impuesto: f.impuesto_codigo && f.impuesto_tarifa ? { codigo: f.impuesto_codigo, tarifaPct: decimal(f.impuesto_tarifa) } : null,
  codigoPrincipal: f.codigo_principal,
  esKit: f.es_kit,
  controlaSerie: f.controla_serie,
  estado: f.estado,
  cpp: decimal(f.cpp),
});

/** Escapa los comodines de LIKE en lo que escribe el usuario. */
const literalLike = (t: string) => t.replace(/[\\%_]/g, (c) => `\\${c}`);

const datosPrisma = (d: DatosProducto) => ({
  nombre: d.nombre,
  descripcion: d.descripcion,
  referencia_fabricante: d.referenciaFabricante,
  marca_id: d.marcaId,
  categoria_id: d.categoriaId,
  impuesto_id: d.impuestoId,
  atributos: d.atributos as Prisma.InputJsonObject,
  controla_serie: d.controlaSerie,
  garantia_dias: d.garantiaDias,
  peso_kg_base: new Prisma.Decimal(d.pesoKgBase),
  volumen_m3_base: new Prisma.Decimal(d.volumenM3Base),
});

const datosPresentacion = (p: PresentacionEntradaNormalizada) => ({
  factor_a_base: new Prisma.Decimal(p.factor),
  es_compra: p.esCompra,
  es_venta: p.esVenta,
  es_predeterminada_venta: p.predeterminadaVenta,
  estado: p.estado,
});

/** Lanzada dentro de la transacción para revertirla cuando la versión ya cambió. */
class ConflictoVersion extends Error {}

@Injectable()
export class PrismaProductosRepositorio implements ProductosRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  async buscar(f: z.output<typeof FiltroProductos>): Promise<{ filas: FilaProducto[]; hayMas: boolean }> {
    const q = f.q?.trim() ?? '';
    const terminos = q.split(/\s+/).filter(Boolean).slice(0, 8);
    const condiciones: Prisma.Sql[] = [];
    if (f.estado !== 'TODOS') condiciones.push(Prisma.sql`p."estado" = ${f.estado}::"EstadoProducto"`);
    if (f.marcaId) condiciones.push(Prisma.sql`p."marca_id" = ${f.marcaId}::uuid`);
    if (f.categoriaId) {
      // La categoría incluye a todas sus subcategorías
      condiciones.push(Prisma.sql`p."categoria_id" IN (
        WITH RECURSIVE arbol AS (
          SELECT "id" FROM "public"."categoria" WHERE "id" = ${f.categoriaId}::uuid
          UNION ALL SELECT h."id" FROM "public"."categoria" h JOIN arbol a ON h."padre_id" = a."id")
        SELECT "id" FROM arbol)`);
    }
    const exacto = Prisma.sql`(upper(p."sku") = upper(${q}) OR EXISTS (SELECT 1 FROM "public"."codigo_barras" cb WHERE cb."producto_id" = p."id" AND cb."codigo" = ${q}))`;
    if (terminos.length) {
      const porTexto = Prisma.join(
        terminos.map((t) => Prisma.sql`p."texto_busqueda" LIKE '%' || nh_normalizar_busqueda(${literalLike(t)}) || '%'`),
        ' AND ',
      );
      condiciones.push(Prisma.sql`((${porTexto}) OR ${exacto})`);
    }
    const donde = condiciones.length ? Prisma.sql`WHERE ${Prisma.join(condiciones, ' AND ')}` : Prisma.empty;
    const orden = terminos.length
      ? Prisma.sql`ORDER BY ${exacto} DESC, similarity(p."texto_busqueda", nh_normalizar_busqueda(${q})) DESC, p."nombre"`
      : Prisma.sql`ORDER BY p."nombre"`;
    const filas = await this.prisma.cliente.$queryRaw<FilaSql[]>`${SELECT_RESUMEN} ${donde} ${orden} LIMIT ${f.limite + 1} OFFSET ${f.desde}`;
    return { filas: filas.slice(0, f.limite).map(aResumen), hayMas: filas.length > f.limite };
  }

  async porCodigo(codigo: string) {
    const cb = await this.prisma.cliente.codigoBarras.findUnique({
      where: { codigo },
      include: { producto_unidad: { select: { id: true, factor_a_base: true, unidad: { select: { codigo: true } } } } },
    });
    if (cb) {
      const pu = cb.producto_unidad;
      return { productoId: cb.producto_id, presentacion: { id: pu.id, unidad: pu.unidad.codigo, factor: pu.factor_a_base.toString() } };
    }
    const p = await this.prisma.cliente.producto.findUnique({ where: { sku: codigo.toUpperCase() }, select: { id: true, unidad_base_id: true } });
    if (!p) return null;
    const base = await this.prisma.cliente.productoUnidad.findUnique({
      where: { producto_id_unidad_id: { producto_id: p.id, unidad_id: p.unidad_base_id } },
      select: { id: true, factor_a_base: true, unidad: { select: { codigo: true } } },
    });
    return base ? { productoId: p.id, presentacion: { id: base.id, unidad: base.unidad.codigo, factor: base.factor_a_base.toString() } } : null;
  }

  async resumen(id: string): Promise<FilaProducto | null> {
    const filas = await this.prisma.cliente.$queryRaw<FilaSql[]>`${SELECT_RESUMEN} WHERE p."id" = ${id}::uuid`;
    return filas[0] ? aResumen(filas[0]) : null;
  }

  async detalle(id: string): Promise<FilaProductoDetalle | null> {
    const p = await this.prisma.cliente.producto.findUnique({
      where: { id },
      include: {
        marca: { select: { id: true, nombre: true } },
        categoria: { select: { id: true, nombre: true } },
        unidad_base: { select: { id: true, codigo: true, nombre: true, decimales: true } },
        impuesto: { select: { id: true, codigo: true, nombre: true, tarifa_pct: true } },
        producto_unidads: {
          orderBy: { factor_a_base: 'asc' },
          include: {
            unidad: { select: { id: true, codigo: true, nombre: true, decimales: true } },
            codigo_barrass: { select: { codigo: true }, orderBy: { codigo: 'asc' } },
            _count: { select: { factura_lineas: true, orden_compra_lineas: true, cotizacion_lineas: true, preventa_lineas: true, lista_precio_items: true } },
          },
        },
      },
    });
    if (!p) return null;
    const resumen = await this.resumen(id);
    return {
      ...(resumen as FilaProducto),
      descripcion: p.descripcion,
      unidadBase: p.unidad_base,
      impuesto: p.impuesto ? { id: p.impuesto.id, codigo: p.impuesto.codigo, nombre: p.impuesto.nombre, tarifaPct: p.impuesto.tarifa_pct.toString() } : null,
      atributos: (p.atributos ?? {}) as Record<string, string>,
      garantiaDias: p.garantia_dias,
      pesoKgBase: p.peso_kg_base.toString(),
      volumenM3Base: p.volumen_m3_base.toString(),
      presentaciones: p.producto_unidads.map((pu) => ({
        id: pu.id,
        unidad: pu.unidad,
        factor: pu.factor_a_base.toString(),
        esCompra: pu.es_compra,
        esVenta: pu.es_venta,
        predeterminadaVenta: pu.es_predeterminada_venta,
        estado: pu.estado,
        esBase: pu.unidad_id === p.unidad_base_id,
        enUso: Object.values(pu._count).some((n) => n > 0),
        codigos: pu.codigo_barrass.map((c) => ({ codigo: c.codigo, tipo: tipoCodigoBarras(c.codigo) })),
      })),
      version: p.version,
      costoUltimo: p.costo_ultimo.toString(),
      creadoEn: p.creado_en.toISOString(),
      actualizadoEn: p.actualizado_en.toISOString(),
    };
  }

  async existeSku(sku: string): Promise<boolean> {
    return (await this.prisma.cliente.producto.count({ where: { sku } })) > 0;
  }

  async contexto(d: Parameters<ProductosRepositorio['contexto']>[0]): Promise<ContextoValidacion> {
    const c = this.prisma.cliente;
    const otro = d.productoId ? { not: d.productoId } : undefined;
    const [categoria, marca, impuesto, unidades, codigosAjenos, skus, skuComoCodigo] = await Promise.all([
      c.categoria.findUnique({ where: { id: d.categoriaId }, select: { estado: true } }),
      d.marcaId ? c.marca.findUnique({ where: { id: d.marcaId }, select: { estado: true } }) : Promise.resolve(undefined),
      c.impuesto.findUnique({ where: { id: d.impuestoId }, select: { estado: true } }),
      c.unidadMedida.findMany({ where: { id: { in: [...d.unidadIds] } }, select: { id: true } }),
      d.codigos.length
        ? c.codigoBarras.findMany({ where: { codigo: { in: [...d.codigos] }, ...(otro ? { producto_id: otro } : {}) }, select: { codigo: true, producto: { select: { sku: true } } } })
        : Promise.resolve([]),
      d.codigos.length
        ? c.producto.findMany({ where: { sku: { in: d.codigos.map((x) => x.toUpperCase()) }, ...(otro ? { id: otro } : {}) }, select: { sku: true } })
        : Promise.resolve([]),
      d.sku ? c.codigoBarras.count({ where: { codigo: d.sku } }) : Promise.resolve(0),
    ]);
    return {
      categoria: categoria ? { activa: categoria.estado === 'ACTIVO' } : null,
      marca: marca === undefined ? undefined : marca ? { activa: marca.estado === 'ACTIVO' } : null,
      impuesto: impuesto ? { activo: impuesto.estado === 'ACTIVO' } : null,
      unidadesExistentes: new Set(unidades.map((u) => u.id)),
      codigosAjenos: new Map(codigosAjenos.map((x) => [x.codigo, x.producto.sku])),
      codigosComoSkuAjeno: skus.map((s) => s.sku),
      skuEsCodigoAjeno: skuComoCodigo > 0,
    };
  }

  crear(sku: string, unidadBaseId: string, d: DatosProducto, presentaciones: readonly PresentacionEntradaNormalizada[]): Promise<{ id: string }> {
    return this.prisma.cliente.$transaction(async (tx) => {
      const { id } = await tx.producto.create({ data: { sku, unidad_base_id: unidadBaseId, ...datosPrisma(d) }, select: { id: true } });
      for (const p of presentaciones) {
        const pu = await tx.productoUnidad.create({ data: { producto_id: id, unidad_id: p.unidadId, ...datosPresentacion(p) }, select: { id: true } });
        if (p.codigos.length) await tx.codigoBarras.createMany({ data: p.codigos.map((codigo) => ({ codigo, producto_id: id, producto_unidad_id: pu.id })) });
      }
      return { id };
    });
  }

  async presentacionesActuales(productoId: string): Promise<PresentacionActual[]> {
    const d = await this.detalle(productoId);
    return (d?.presentaciones ?? []).map((p) => ({ id: p.id, unidadId: p.unidad.id, factor: p.factor, esBase: p.esBase, enUso: p.enUso, codigos: p.codigos.map((c) => c.codigo) }));
  }

  async guardarEdicion(
    id: string,
    version: number,
    d: DatosProducto & { readonly estado: EstadoProducto },
    presentaciones: readonly PresentacionEntradaNormalizada[],
    plan: PlanPresentaciones,
  ): Promise<'ok' | 'conflicto'> {
    try {
      await this.prisma.cliente.$transaction(async (tx) => {
        // Bloqueo optimista: solo actualiza si nadie más guardó desde que se leyó la ficha
        const { count } = await tx.producto.updateMany({ where: { id, version }, data: { ...datosPrisma(d), estado: d.estado } });
        if (count !== 1) throw new ConflictoVersion();

        for (const p of plan.actualizar) await tx.productoUnidad.update({ where: { id: p.id }, data: datosPresentacion(p) });
        if (plan.inactivar.length) await tx.productoUnidad.updateMany({ where: { id: { in: [...plan.inactivar] } }, data: { estado: 'INACTIVO', es_predeterminada_venta: false } });
        const creadas = new Map<PresentacionEntradaNormalizada, string>();
        for (const p of plan.crear) {
          const pu = await tx.productoUnidad.create({ data: { producto_id: id, unidad_id: p.unidadId, ...datosPresentacion(p) }, select: { id: true } });
          creadas.set(p, pu.id);
        }
        if (plan.codigosEliminar.length) await tx.codigoBarras.deleteMany({ where: { producto_id: id, codigo: { in: [...plan.codigosEliminar] } } });
        if (plan.codigosCrear.length) {
          await tx.codigoBarras.createMany({
            data: plan.codigosCrear.map((c) => {
              const destino = presentaciones[c.indice] as PresentacionEntradaNormalizada;
              return { codigo: c.codigo, producto_id: id, producto_unidad_id: c.presentacionId ?? (creadas.get(destino) as string) };
            }),
          });
        }
      });
      return 'ok';
    } catch (e) {
      if (e instanceof ConflictoVersion) return 'conflicto';
      throw e;
    }
  }
}