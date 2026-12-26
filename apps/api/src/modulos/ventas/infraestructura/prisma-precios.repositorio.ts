import { Injectable } from '@nestjs/common';
import { Prisma } from '@nohemi/db';
import type {
  EdicionListaPrecioValidada, FiltroPreciosLista, HistorialPrecio, ListaPrecioResumen, NuevaEscalaValidada, NuevaListaPrecioValidada, SegmentoCliente,
} from '@nohemi/contracts';
import { type DomainError, type Result, domainError, err, ok } from '@nohemi/domain-core';
import { traducirErrorBaseDatos } from '../../../comun/errores/errores-base-datos';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import type { DatosLiquidacion, FilaMasivaDetallada, FilaPrecioBruta, ListaRef, OrigenPrecio, PreciosRepositorio, PresentacionVenta } from '../aplicacion/puertos';

/** CPP por unidad base; un kit no tiene existencias propias: su costo es el de sus componentes. */
const COSTO = Prisma.sql`CASE WHEN p."es_kit" THEN coalesce((
    SELECT sum(kc."cantidad_base" * c."cpp") FROM "kit_componente" kc JOIN "producto" c ON c."id" = kc."componente_id"
    WHERE kc."kit_id" = p."id"), 0) ELSE p."cpp" END`;

const aRef = (l: { id: string; codigo: string; nombre: string; estado: string; es_predeterminada: boolean }): ListaRef => ({
  id: l.id,
  codigo: l.codigo,
  nombre: l.nombre,
  activa: l.estado === 'ACTIVO',
  predeterminada: l.es_predeterminada,
});

/** Ejecuta y traduce errores de PostgreSQL; una restricción única conocida se informa como DUPLICADO. */
async function capturar<T>(fn: () => Promise<T>, duplicados: Readonly<Record<string, string>> = {}): Promise<Result<T, DomainError>> {
  try {
    return ok(await fn());
  } catch (e) {
    const traducido = traducirErrorBaseDatos(e);
    if (!traducido) throw e;
    const restriccion = traducido.detalle?.restriccion;
    const mensaje = typeof restriccion === 'string' ? duplicados[restriccion] : undefined;
    return err(mensaje ? domainError('DUPLICADO', mensaje) : traducido);
  }
}

@Injectable()
export class PrismaPreciosRepositorio implements PreciosRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  async listas(incluirInactivas: boolean): Promise<ListaPrecioResumen[]> {
    const l = await this.prisma.cliente.$queryRaw<
      { id: string; codigo: string; nombre: string; segmento: SegmentoCliente; descripcion: string | null; es_predeterminada: boolean; estado: 'ACTIVO' | 'INACTIVO'; actualizado_en: Date; precios: bigint; escalas: bigint }[]
    >`
      SELECT lp."id", lp."codigo", lp."nombre", lp."segmento", lp."descripcion", lp."es_predeterminada", lp."estado", lp."actualizado_en",
        (SELECT count(*) FROM "lista_precio_item" li
           JOIN "producto_unidad" v ON v."id" = li."producto_unidad_id" AND v."es_venta" AND v."estado" = 'ACTIVO'
           JOIN "producto" p ON p."id" = v."producto_id" AND p."estado" = 'ACTIVO'
         WHERE li."lista_precio_id" = lp."id") AS "precios",
        (SELECT count(*) FROM "escala_descuento" e WHERE e."lista_precio_id" = lp."id") AS "escalas"
      FROM "lista_precio" lp
      WHERE ${incluirInactivas} OR lp."estado" = 'ACTIVO'
      ORDER BY lp."es_predeterminada" DESC, lp."estado", lp."nombre"`;
    return l.map((x) => ({
      id: x.id,
      codigo: x.codigo,
      nombre: x.nombre,
      segmento: x.segmento,
      descripcion: x.descripcion,
      predeterminada: x.es_predeterminada,
      estado: x.estado,
      precios: Number(x.precios),
      escalas: Number(x.escalas),
      actualizadoEn: x.actualizado_en.toISOString(),
    }));
  }

  async lista(id: string): Promise<ListaRef | null> {
    const l = await this.prisma.cliente.listaPrecio.findUnique({ where: { id } });
    return l ? aRef(l) : null;
  }

  async predeterminada(): Promise<ListaRef | null> {
    const l = await this.prisma.cliente.listaPrecio.findFirst({ where: { es_predeterminada: true } });
    return l ? aRef(l) : null;
  }

  crearLista(d: NuevaListaPrecioValidada) {
    return capturar(async () => {
      const l = await this.prisma.cliente.listaPrecio.create({
        data: { codigo: d.codigo, nombre: d.nombre, segmento: d.segmento, descripcion: d.descripcion },
        select: { id: true },
      });
      return { id: l.id };
    }, { lista_precio_codigo_key: `Ya existe una lista con el código ${d.codigo}` });
  }

  editarLista(id: string, d: EdicionListaPrecioValidada) {
    return capturar(async () => {
      await this.prisma.cliente.listaPrecio.update({ where: { id }, data: { nombre: d.nombre, segmento: d.segmento, descripcion: d.descripcion, estado: d.estado } });
    });
  }

  async hacerPredeterminada(id: string): Promise<void> {
    await this.prisma.cliente.$transaction([
      this.prisma.cliente.listaPrecio.updateMany({ where: { es_predeterminada: true }, data: { es_predeterminada: false } }),
      this.prisma.cliente.listaPrecio.update({ where: { id }, data: { es_predeterminada: true } }),
    ]);
  }

  async precios(listaId: string, f: FiltroPreciosLista & { pagina: number }, porPagina: number): Promise<{ filas: FilaPrecioBruta[]; total: number }> {
    const pred = await this.predeterminada();
    const condiciones: Prisma.Sql[] = [
      Prisma.sql`p."estado" = 'ACTIVO'`,
      Prisma.sql`EXISTS (SELECT 1 FROM "producto_unidad" v WHERE v."producto_id" = p."id" AND v."es_venta" AND v."estado" = 'ACTIVO')`,
    ];
    if (f.q) {
      const q = f.q.replace(/[\\%_]/g, (c) => `\\${c}`);
      condiciones.push(Prisma.sql`(p."sku" ILIKE ${`%${q}%`} OR p."texto_busqueda" LIKE '%' || nh_normalizar_busqueda(${q}) || '%')`);
    }
    if (f.categoriaId) condiciones.push(Prisma.sql`p."categoria_id" IN (SELECT "id" FROM cats)`);
    if (f.vista === 'SIN_PRECIO') {
      condiciones.push(Prisma.sql`EXISTS (SELECT 1 FROM "producto_unidad" v WHERE v."producto_id" = p."id" AND v."es_venta" AND v."estado" = 'ACTIVO'
        AND NOT EXISTS (SELECT 1 FROM "lista_precio_item" li WHERE li."lista_precio_id" = ${listaId}::uuid AND li."producto_unidad_id" = v."id"))`);
    }
    if (f.vista === 'BAJO_MARGEN') {
      condiciones.push(Prisma.sql`(${COSTO}) > 0 AND EXISTS (
        SELECT 1 FROM "producto_unidad" v JOIN "lista_precio_item" li ON li."producto_unidad_id" = v."id" AND li."lista_precio_id" = ${listaId}::uuid
        WHERE v."producto_id" = p."id" AND v."es_venta" AND v."estado" = 'ACTIVO'
          AND li."precio" < (${COSTO}) * v."factor_a_base" * (100 + cat."margen_minimo_pct") / 100)`);
    }
    const filas = await this.prisma.cliente.$queryRaw<
      { id: string; sku: string; nombre: string; categoria: string; es_kit: boolean; iva: Prisma.Decimal; margen: Prisma.Decimal; costo: Prisma.Decimal; total: bigint; presentaciones: unknown }[]
    >`
      WITH RECURSIVE cats AS (
        SELECT "id" FROM "categoria" WHERE "id" = ${f.categoriaId ?? null}::uuid
        UNION SELECT c."id" FROM "categoria" c JOIN cats ON c."padre_id" = cats."id"
      )
      SELECT p."id", p."sku", p."nombre", cat."nombre" AS "categoria", p."es_kit", coalesce(i."tarifa_pct", 0) AS "iva",
        cat."margen_minimo_pct" AS "margen", (${COSTO}) AS "costo", count(*) OVER () AS "total",
        (SELECT json_agg(json_build_object(
            'productoUnidadId', v."id", 'unidad', u."codigo", 'factor', v."factor_a_base"::text, 'predeterminada', v."es_predeterminada_venta",
            'precio', li."precio"::text, 'referencia', ri."precio"::text, 'actualizadoEn', li."actualizado_en")
          ORDER BY v."factor_a_base", u."codigo")
         FROM "producto_unidad" v JOIN "unidad_medida" u ON u."id" = v."unidad_id"
         LEFT JOIN "lista_precio_item" li ON li."lista_precio_id" = ${listaId}::uuid AND li."producto_unidad_id" = v."id"
         LEFT JOIN "lista_precio_item" ri ON ri."lista_precio_id" = ${pred?.id ?? null}::uuid AND ri."producto_unidad_id" = v."id"
         WHERE v."producto_id" = p."id" AND v."es_venta" AND v."estado" = 'ACTIVO') AS "presentaciones"
      FROM "producto" p
      JOIN "categoria" cat ON cat."id" = p."categoria_id"
      LEFT JOIN "impuesto" i ON i."id" = p."impuesto_id"
      WHERE ${Prisma.join(condiciones, ' AND ')}
      ORDER BY p."sku"
      LIMIT ${porPagina} OFFSET ${(f.pagina - 1) * porPagina}`;
    const n = (v: string | null) => (v === null ? null : new Prisma.Decimal(v).toString());
    return {
      total: Number(filas[0]?.total ?? 0),
      filas: filas.map((x) => ({
        producto: {
          id: x.id,
          sku: x.sku,
          nombre: x.nombre,
          categoria: x.categoria,
          esKit: x.es_kit,
          ivaPct: x.iva.toString(),
          margenMinimoPct: x.margen.toString(),
          cpp: x.costo.toString(),
        },
        presentaciones: (
          x.presentaciones as { productoUnidadId: string; unidad: string; factor: string; predeterminada: boolean; precio: string | null; referencia: string | null; actualizadoEn: string | null }[]
        ).map((p) => ({
          ...p,
          factor: new Prisma.Decimal(p.factor).toString(),
          precio: n(p.precio),
          referencia: pred?.id === listaId ? null : n(p.referencia),
          actualizadoEn: p.actualizadoEn ? new Date(p.actualizadoEn).toISOString() : null,
        })),
      })),
    };
  }

  async presentaciones(ids: readonly string[]): Promise<Map<string, PresentacionVenta>> {
    if (!ids.length) return new Map();
    const filas = await this.prisma.cliente.$queryRaw<
      { id: string; producto_id: string; sku: string; nombre: string; unidad: string; factor: Prisma.Decimal; vendible: boolean; iva: Prisma.Decimal; costo: Prisma.Decimal; margen: Prisma.Decimal }[]
    >`
      SELECT v."id", p."id" AS "producto_id", p."sku", p."nombre", u."codigo" AS "unidad", v."factor_a_base" AS "factor",
        (v."es_venta" AND v."estado" = 'ACTIVO' AND p."estado" = 'ACTIVO') AS "vendible",
        coalesce(i."tarifa_pct", 0) AS "iva", (${COSTO}) AS "costo", cat."margen_minimo_pct" AS "margen"
      FROM "producto_unidad" v
      JOIN "producto" p ON p."id" = v."producto_id"
      JOIN "unidad_medida" u ON u."id" = v."unidad_id"
      JOIN "categoria" cat ON cat."id" = p."categoria_id"
      LEFT JOIN "impuesto" i ON i."id" = p."impuesto_id"
      WHERE v."id" = ANY(${[...ids]}::uuid[])`;
    return new Map(
      filas.map((x) => [
        x.id,
        {
          productoUnidadId: x.id,
          productoId: x.producto_id,
          sku: x.sku,
          nombre: x.nombre,
          unidad: x.unidad,
          factor: x.factor.toString(),
          vendible: x.vendible,
          ivaPct: x.iva.toString(),
          cpp: x.costo.toString(),
          margenMinimoPct: x.margen.toString(),
        },
      ]),
    );
  }

  async guardarPrecios(listaId: string, cambios: readonly { productoUnidadId: string; precio: string | null }[], origen: OrigenPrecio, usuarioId: string): Promise<number> {
    return this.prisma.cliente.$transaction(
      async (tx) => {
        const actuales = await tx.listaPrecioItem.findMany({
          where: { lista_precio_id: listaId, producto_unidad_id: { in: cambios.map((c) => c.productoUnidadId) } },
          select: { producto_unidad_id: true, precio: true },
        });
        const antes = new Map(actuales.map((a) => [a.producto_unidad_id, a.precio]));
        let cambiados = 0;
        const historial: Prisma.PrecioHistorialCreateManyInput[] = [];
        for (const c of cambios) {
          const previo = antes.get(c.productoUnidadId) ?? null;
          if (c.precio === null) {
            if (previo === null) continue;
            await tx.listaPrecioItem.delete({ where: { lista_precio_id_producto_unidad_id: { lista_precio_id: listaId, producto_unidad_id: c.productoUnidadId } } });
          } else {
            if (previo !== null && previo.equals(c.precio)) continue;
            await tx.listaPrecioItem.upsert({
              where: { lista_precio_id_producto_unidad_id: { lista_precio_id: listaId, producto_unidad_id: c.productoUnidadId } },
              create: { lista_precio_id: listaId, producto_unidad_id: c.productoUnidadId, precio: c.precio, actualizado_por_id: usuarioId },
              update: { precio: c.precio, vigente_desde: new Date(), actualizado_por_id: usuarioId },
            });
          }
          cambiados += 1;
          historial.push({ lista_precio_id: listaId, producto_unidad_id: c.productoUnidadId, precio_anterior: previo, precio_nuevo: c.precio, origen, usuario_id: usuarioId });
        }
        if (historial.length) {
          await tx.precioHistorial.createMany({ data: historial });
          await tx.listaPrecio.update({ where: { id: listaId }, data: { actualizado_en: new Date() } });
        }
        return cambiados;
      },
      { timeout: 60_000, maxWait: 10_000 },
    );
  }

  async candidatosMasivos(listaId: string, categoriaId: string | null, origenId: string | null): Promise<FilaMasivaDetallada[]> {
    const filas = await this.prisma.cliente.$queryRaw<
      { id: string; sku: string; nombre: string; unidad: string; factor: Prisma.Decimal; iva: Prisma.Decimal; costo: Prisma.Decimal; margen: Prisma.Decimal; actual: Prisma.Decimal | null; origen: Prisma.Decimal | null }[]
    >`
      WITH RECURSIVE cats AS (
        SELECT "id" FROM "categoria" WHERE "id" = ${categoriaId}::uuid
        UNION SELECT c."id" FROM "categoria" c JOIN cats ON c."padre_id" = cats."id"
      )
      SELECT v."id", p."sku", p."nombre", u."codigo" AS "unidad", v."factor_a_base" AS "factor", coalesce(i."tarifa_pct", 0) AS "iva",
        (${COSTO}) AS "costo", cat."margen_minimo_pct" AS "margen", li."precio" AS "actual", oi."precio" AS "origen"
      FROM "producto_unidad" v
      JOIN "producto" p ON p."id" = v."producto_id"
      JOIN "unidad_medida" u ON u."id" = v."unidad_id"
      JOIN "categoria" cat ON cat."id" = p."categoria_id"
      LEFT JOIN "impuesto" i ON i."id" = p."impuesto_id"
      LEFT JOIN "lista_precio_item" li ON li."lista_precio_id" = ${listaId}::uuid AND li."producto_unidad_id" = v."id"
      LEFT JOIN "lista_precio_item" oi ON oi."lista_precio_id" = ${origenId}::uuid AND oi."producto_unidad_id" = v."id"
      WHERE v."es_venta" AND v."estado" = 'ACTIVO' AND p."estado" = 'ACTIVO'
        AND (${categoriaId}::uuid IS NULL OR p."categoria_id" IN (SELECT "id" FROM cats))
      ORDER BY p."sku", v."factor_a_base"`;
    return filas.map((x) => ({
      productoUnidadId: x.id,
      sku: x.sku,
      nombre: x.nombre,
      unidad: x.unidad,
      factor: x.factor.toString(),
      ivaPct: x.iva.toString(),
      cpp: x.costo.toString(),
      margenMinimoPct: x.margen.toString(),
      precioActual: x.actual?.toString() ?? null,
      precioOrigen: x.origen?.toString() ?? null,
    }));
  }

  async historial(listaId: string, productoUnidadId: string): Promise<HistorialPrecio> {
    const h = await this.prisma.cliente.precioHistorial.findMany({
      where: { lista_precio_id: listaId, producto_unidad_id: productoUnidadId },
      include: { usuario: { select: { nombre_completo: true } } },
      orderBy: { en: 'desc' },
      take: 50,
    });
    return h.map((x) => ({
      precioAnterior: x.precio_anterior?.toString() ?? null,
      precioNuevo: x.precio_nuevo?.toString() ?? null,
      origen: x.origen as HistorialPrecio[number]['origen'],
      usuario: x.usuario.nombre_completo,
      en: x.en.toISOString(),
    }));
  }

  async escalas(listaId: string) {
    const e = await this.prisma.cliente.escalaDescuento.findMany({
      where: { lista_precio_id: listaId },
      include: {
        producto: { select: { id: true, sku: true, nombre: true, unidad_base: { select: { codigo: true } } } },
        categoria: { select: { id: true, nombre: true, padre_id: true } },
      },
      orderBy: [{ producto_id: 'asc' }, { categoria_id: 'asc' }, { cantidad_minima_base: 'asc' }],
    });
    return e.map((x) => ({
      id: x.id,
      productoId: x.producto_id,
      categoriaId: x.categoria_id,
      cantidadMinimaBase: x.cantidad_minima_base.toString(),
      descuentoPct: x.descuento_pct.toString(),
      producto: x.producto ? { id: x.producto.id, sku: x.producto.sku, nombre: x.producto.nombre, unidadBase: x.producto.unidad_base.codigo } : null,
      categoria: x.categoria ? { id: x.categoria.id, nombre: x.categoria.nombre, padreId: x.categoria.padre_id } : null,
    }));
  }

  async categoriasArbol() {
    const c = await this.prisma.cliente.categoria.findMany({ select: { id: true, nombre: true, padre_id: true } });
    return c.map((x) => ({ id: x.id, nombre: x.nombre, padreId: x.padre_id }));
  }

  async existeProductoActivo(id: string): Promise<boolean> {
    return (await this.prisma.cliente.producto.count({ where: { id, estado: 'ACTIVO' } })) === 1;
  }

  async existeCategoriaActiva(id: string): Promise<boolean> {
    return (await this.prisma.cliente.categoria.count({ where: { id, estado: 'ACTIVO' } })) === 1;
  }

  crearEscala(listaId: string, d: NuevaEscalaValidada) {
    return capturar(async () => {
      const e = await this.prisma.cliente.escalaDescuento.create({
        data: {
          lista_precio_id: listaId,
          producto_id: d.productoId,
          categoria_id: d.categoriaId,
          cantidad_minima_base: d.cantidadMinimaBase,
          descuento_pct: d.descuentoPct,
        },
        select: { id: true },
      });
      return { id: e.id };
    }, { escala_descuento_tramo_key: 'Ya hay un descuento desde esa cantidad para el mismo alcance' });
  }

  async eliminarEscala(listaId: string, escalaId: string): Promise<boolean> {
    return (await this.prisma.cliente.escalaDescuento.deleteMany({ where: { id: escalaId, lista_precio_id: listaId } })).count === 1;
  }

  async datosLiquidacion(listaId: string, predeterminadaId: string, productoUnidadIds: readonly string[]): Promise<Map<string, DatosLiquidacion>> {
    const pres = await this.presentaciones(productoUnidadIds);
    if (!pres.size) return new Map();
    const productos = [...new Set([...pres.values()].map((p) => p.productoId))];
    const [precios, cadenas] = await Promise.all([
      this.prisma.cliente.listaPrecioItem.findMany({
        where: { lista_precio_id: { in: [listaId, predeterminadaId] }, producto_unidad_id: { in: [...pres.keys()] } },
        select: { lista_precio_id: true, producto_unidad_id: true, precio: true },
      }),
      this.prisma.cliente.$queryRaw<{ producto_id: string; categorias: string[] }[]>`
        WITH RECURSIVE cadena AS (
          SELECT p."id" AS "producto_id", p."categoria_id", 0 AS "nivel" FROM "producto" p WHERE p."id" = ANY(${productos}::uuid[])
          UNION ALL
          SELECT c."producto_id", cat."padre_id", c."nivel" + 1
          FROM cadena c JOIN "categoria" cat ON cat."id" = c."categoria_id" WHERE cat."padre_id" IS NOT NULL
        )
        SELECT "producto_id", array_agg("categoria_id"::text ORDER BY "nivel") AS "categorias" FROM cadena GROUP BY "producto_id"`,
    ]);
    const precio = (lista: string, pu: string) => precios.find((x) => x.lista_precio_id === lista && x.producto_unidad_id === pu)?.precio.toString() ?? null;
    const categorias = new Map(cadenas.map((c) => [c.producto_id, c.categorias]));
    return new Map(
      [...pres.values()].map((p) => [
        p.productoUnidadId,
        {
          presentacion: p,
          precioLista: precio(listaId, p.productoUnidadId),
          precioReferencia: precio(predeterminadaId, p.productoUnidadId),
          categorias: categorias.get(p.productoId) ?? [],
        },
      ]),
    );
  }

  async descuentoLibre(): Promise<unknown> {
    return (await this.prisma.cliente.parametroSistema.findUnique({ where: { clave: 'ventas.descuento_libre_pct' } }))?.valor ?? null;
  }
  async listaDeCliente(clienteId: string): Promise<{ listaPrecioId: string; razonSocial: string; activo: boolean } | null> {
    const c = await this.prisma.cliente.cliente.findUnique({ where: { id: clienteId }, include: { tercero: { select: { razon_social: true } } } });
    return c ? { listaPrecioId: c.lista_precio_id, razonSocial: c.tercero.razon_social, activo: c.estado === 'ACTIVO' } : null;
  }

  clientesConLista(listaId: string): Promise<number> {
    return this.prisma.cliente.cliente.count({ where: { lista_precio_id: listaId, estado: 'ACTIVO' } });
  }
}