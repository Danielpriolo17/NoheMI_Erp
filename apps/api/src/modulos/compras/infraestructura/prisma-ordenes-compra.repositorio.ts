import { Injectable } from '@nestjs/common';
import type { Prisma } from '@nohemi/db';
import type { LineaSugerida } from '@nohemi/contracts';
import { type DomainError, type Result, dec, domainError, err, formatoNit, ok } from '@nohemi/domain-core';
import { traducirErrorBaseDatos } from '../../../comun/errores/errores-base-datos';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import type {
  CabeceraOc, ContextoOc, FiltroOcPersistencia, FilaOcDetalle, FilaOcResumen, OcPersistible, OrdenesCompraRepositorio, ProductoParaOc,
} from '../aplicacion/puertos';
import { avanceRecepcion, type EstadoOc, valorarLinea } from '../dominio/orden-compra';

const fechaIso = (d: Date) => d.toISOString().slice(0, 10);

const incluirResumen = {
  proveedor: { include: { tercero: { select: { razon_social: true, numero_identificacion: true, dv: true } } } },
  bodega: { select: { id: true, codigo: true, nombre: true, sucursal: { select: { nombre: true } } } },
  creada_por: { select: { nombre_completo: true } },
  orden_compra_lineas: { select: { cantidad_base: true, cantidad_recibida_base: true } },
} as const;
type FilaResumen = Prisma.OrdenCompraGetPayload<{ include: typeof incluirResumen }>;

function resumen(o: FilaResumen): FilaOcResumen {
  return {
    id: o.id,
    numero: o.numero,
    estado: o.estado,
    proveedor: {
      id: o.proveedor.id,
      razonSocial: o.proveedor.tercero.razon_social,
      identificacion: formatoNit(o.proveedor.tercero.numero_identificacion, o.proveedor.tercero.dv),
    },
    bodega: { id: o.bodega.id, codigo: o.bodega.codigo, nombre: o.bodega.nombre, sucursal: o.bodega.sucursal.nombre },
    fecha: fechaIso(o.fecha),
    fechaEsperada: o.fecha_esperada ? fechaIso(o.fecha_esperada) : null,
    lineas: o.orden_compra_lineas.length,
    avancePct: avanceRecepcion(o.orden_compra_lineas.map((l) => ({ cantidadBase: l.cantidad_base.toString(), recibidaBase: l.cantidad_recibida_base.toString() }))),
    total: o.total.toString(),
    creadaPor: o.creada_por.nombre_completo,
    sucursalId: o.sucursal_id,
  };
}

/** Errores de la base (triggers de ciclo de vida, SoD) como errores de dominio. */
async function enTransaccion<T>(f: () => Promise<T>): Promise<Result<T, DomainError>> {
  try {
    return ok(await f());
  } catch (e) {
    const traducido = traducirErrorBaseDatos(e);
    if (traducido) return err(traducido);
    throw e;
  }
}

@Injectable()
export class PrismaOrdenesCompraRepositorio implements OrdenesCompraRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  async contexto(proveedorId: string, bodegaId: string, productoIds: readonly string[]): Promise<ContextoOc> {
    const c = this.prisma.cliente;
    const [proveedor, bodega, productos] = await Promise.all([
      c.proveedor.findUnique({ where: { id: proveedorId }, select: { estado: true, tiempo_entrega_dias: true } }),
      c.bodega.findUnique({ where: { id: bodegaId }, select: { sucursal_id: true, codigo: true, es_virtual: true, estado: true, permite_recepcion: true } }),
      c.producto.findMany({
        where: { id: { in: [...productoIds] } },
        select: {
          id: true,
          sku: true,
          estado: true,
          es_kit: true,
          unidad_base: { select: { decimales: true } },
          impuesto: { select: { id: true, tarifa_pct: true, estado: true } },
          producto_unidads: { select: { id: true, factor_a_base: true, es_compra: true, estado: true, unidad: { select: { codigo: true } } } },
        },
      }),
    ]);
    return {
      proveedor: proveedor ? { estado: proveedor.estado, tiempoEntregaDias: proveedor.tiempo_entrega_dias } : null,
      bodega: bodega
        ? { sucursalId: bodega.sucursal_id, codigo: bodega.codigo, esVirtual: bodega.es_virtual, activa: bodega.estado === 'ACTIVO', permiteRecepcion: bodega.permite_recepcion }
        : null,
      productos: new Map(
        productos.map((p): [string, ProductoParaOc] => [
          p.id,
          {
            sku: p.sku,
            estado: p.estado,
            esKit: p.es_kit,
            decimales: p.unidad_base.decimales,
            impuesto: p.impuesto?.estado === 'ACTIVO' ? { id: p.impuesto.id, tarifaPct: p.impuesto.tarifa_pct.toString() } : null,
            presentaciones: new Map(
              p.producto_unidads.map((u) => [u.id, { factor: u.factor_a_base.toString(), codigo: u.unidad.codigo, esCompra: u.es_compra, activa: u.estado === 'ACTIVO' }]),
            ),
          },
        ]),
      ),
    };
  }

  private datosCabecera(d: OcPersistible) {
    return {
      proveedor_id: d.proveedorId,
      bodega_id: d.bodegaId,
      sucursal_id: d.sucursalId,
      fecha: new Date(`${d.fecha}T00:00:00Z`),
      fecha_esperada: d.fechaEsperada ? new Date(`${d.fechaEsperada}T00:00:00Z`) : null,
      observaciones: d.observaciones,
      subtotal: d.subtotal,
      impuestos: d.impuestos,
      total: d.total,
      creada_por_id: d.elaboradaPorId,
    };
  }

  private datosLineas(ordenId: string, d: OcPersistible) {
    return d.lineas.map((l) => ({
      orden_compra_id: ordenId,
      producto_id: l.productoId,
      producto_unidad_id: l.presentacionId,
      cantidad: l.cantidad,
      cantidad_base: l.cantidadBase,
      costo_unitario: l.costoUnitario,
      descuento_pct: l.descuentoPct,
      impuesto_id: l.impuestoId,
    }));
  }

  async crear(d: OcPersistible): Promise<{ id: string; numero: string }> {
    return this.prisma.cliente.$transaction(async (tx) => {
      const [{ n }] = await tx.$queryRaw<[{ n: bigint }]>`SELECT nextval('orden_compra_numero_seq') AS n`;
      const numero = `OC-${String(n).padStart(6, '0')}`;
      const oc = await tx.ordenCompra.create({ data: { numero, ...this.datosCabecera(d) }, select: { id: true } });
      await tx.ordenCompraLinea.createMany({ data: this.datosLineas(oc.id, d) });
      return { id: oc.id, numero };
    });
  }

  reemplazar(id: string, d: OcPersistible): Promise<Result<void, DomainError>> {
    return enTransaccion(() =>
      this.prisma.cliente.$transaction(async (tx) => {
        // Bloquea la OC: una aprobación simultánea espera y luego ve el borrador definitivo
        const [fila] = await tx.$queryRaw<{ estado: EstadoOc }[]>`SELECT "estado" FROM "orden_compra" WHERE "id" = ${id}::uuid FOR UPDATE`;
        if (fila?.estado !== 'BORRADOR') throw new RechazoOc(domainError('TRANSICION_INVALIDA', 'La OC ya no está en borrador'));
        await tx.ordenCompraLinea.deleteMany({ where: { orden_compra_id: id } });
        await tx.ordenCompra.update({ where: { id }, data: this.datosCabecera(d) });
        await tx.ordenCompraLinea.createMany({ data: this.datosLineas(id, d) });
      }),
    ).catch(capturarRechazo);
  }

  async cabecera(id: string): Promise<CabeceraOc | null> {
    const o = await this.prisma.cliente.ordenCompra.findUnique({
      where: { id },
      select: {
        id: true,
        numero: true,
        estado: true,
        creada_por_id: true,
        sucursal_id: true,
        observaciones: true,
        _count: { select: { recepcions: { where: { estado: { not: 'RECHAZADA' } } } } },
      },
    });
    return o
      ? { id: o.id, numero: o.numero, estado: o.estado, creadaPorId: o.creada_por_id, sucursalId: o.sucursal_id, observaciones: o.observaciones, recepciones: o._count.recepcions }
      : null;
  }

  aprobar(id: string, usuarioId: string, ahora: Date): Promise<Result<void, DomainError>> {
    return enTransaccion(() =>
      this.prisma.cliente.$transaction(async (tx) => {
        const r = await tx.ordenCompra.updateMany({
          where: { id, estado: 'BORRADOR' },
          data: { estado: 'APROBADA', aprobada_por_id: usuarioId, aprobada_en: ahora },
        });
        if (r.count === 0) throw new RechazoOc(domainError('TRANSICION_INVALIDA', 'La OC ya no está en borrador'));
        // El proveedor queda asociado a lo que suministra (el último costo se fija al recibir)
        const oc = await tx.ordenCompra.findUniqueOrThrow({ where: { id }, select: { proveedor_id: true, orden_compra_lineas: { select: { producto_id: true } } } });
        await tx.proveedorProducto.createMany({
          data: oc.orden_compra_lineas.map((l) => ({ proveedor_id: oc.proveedor_id, producto_id: l.producto_id })),
          skipDuplicates: true,
        });
      }),
    ).catch(capturarRechazo);
  }

  cambiarEstado(id: string, estado: 'ANULADA' | 'CERRADA', observaciones: string): Promise<Result<void, DomainError>> {
    return enTransaccion(async () => {
      await this.prisma.cliente.ordenCompra.update({ where: { id }, data: { estado, observaciones } });
    });
  }

  async listar(f: FiltroOcPersistencia, limite: number): Promise<FilaOcResumen[]> {
    const q = f.q?.trim();
    const filas = await this.prisma.cliente.ordenCompra.findMany({
      where: {
        ...(f.estados ? { estado: { in: [...f.estados] } } : {}),
        ...(f.proveedorId ? { proveedor_id: f.proveedorId } : {}),
        ...(f.bodegaId ? { bodega_id: f.bodegaId } : {}),
        ...(f.sucursales ? { sucursal_id: { in: [...f.sucursales] } } : {}),
        ...(q
          ? {
              OR: [
                { numero: { contains: q.toUpperCase() } },
                { proveedor: { tercero: { razon_social: { contains: q, mode: 'insensitive' as const } } } },
                { proveedor: { tercero: { numero_identificacion: { startsWith: q.replace(/[.\s-]/g, '') } } } },
              ],
            }
          : {}),
      },
      include: incluirResumen,
      orderBy: [{ creado_en: 'desc' }],
      take: limite,
    });
    return filas.map(resumen);
  }

  async detalle(id: string): Promise<FilaOcDetalle | null> {
    const o = await this.prisma.cliente.ordenCompra.findUnique({
      where: { id },
      include: {
        ...incluirResumen,
        proveedor: { include: { tercero: true } },
        bodega: { select: { id: true, codigo: true, nombre: true, sucursal: { select: { nombre: true, direccion: true, ciudad: true } } } },
        aprobada_por: { select: { nombre_completo: true } },
        recepcions: { select: { id: true, numero: true, estado: true, creado_en: true }, orderBy: { creado_en: 'desc' } },
        orden_compra_lineas: {
          include: {
            producto: { select: { id: true, sku: true, nombre: true, controla_serie: true, unidad_base: { select: { codigo: true, decimales: true } } } },
            producto_unidad: { select: { id: true, factor_a_base: true, unidad: { select: { codigo: true } } } },
            impuesto: { select: { codigo: true, tarifa_pct: true } },
          },
          orderBy: { producto: { nombre: 'asc' } },
        },
      },
    });
    if (!o) return null;
    const referencias = new Map(
      (
        await this.prisma.cliente.proveedorProducto.findMany({
          where: { proveedor_id: o.proveedor_id, producto_id: { in: o.orden_compra_lineas.map((l) => l.producto_id) } },
          select: { producto_id: true, referencia_proveedor: true },
        })
      ).map((r) => [r.producto_id, r.referencia_proveedor]),
    );
    const t = o.proveedor.tercero;
    return {
      ...resumen(o),
      proveedor: {
        id: o.proveedor.id,
        razonSocial: t.razon_social,
        identificacion: formatoNit(t.numero_identificacion, t.dv),
        direccion: t.direccion,
        ciudad: t.ciudad,
        telefono: t.telefono,
        email: t.email,
        plazoDias: o.proveedor.plazo_dias,
      },
      bodega: {
        id: o.bodega.id,
        codigo: o.bodega.codigo,
        nombre: o.bodega.nombre,
        sucursal: o.bodega.sucursal.nombre,
        direccion: o.bodega.sucursal.direccion,
        ciudad: o.bodega.sucursal.ciudad,
      },
      observaciones: o.observaciones,
      subtotal: o.subtotal.toString(),
      impuestos: o.impuestos.toString(),
      creadaPorId: o.creada_por_id,
      aprobadaPor: o.aprobada_por?.nombre_completo ?? null,
      aprobadaEn: o.aprobada_en?.toISOString() ?? null,
      creadoEn: o.creado_en.toISOString(),
      recepciones: o.recepcions.map((r) => ({ id: r.id, numero: r.numero, estado: r.estado, creadoEn: r.creado_en.toISOString() })),
      lineasDetalle: o.orden_compra_lineas.map((l) => {
        const v = valorarLinea({
          cantidad: l.cantidad.toString(),
          costoUnitario: l.costo_unitario.toString(),
          descuentoPct: l.descuento_pct.toString(),
          tarifaPct: l.impuesto?.tarifa_pct.toString() ?? null,
        });
        return {
          id: l.id,
          producto: {
            id: l.producto.id,
            sku: l.producto.sku,
            nombre: l.producto.nombre,
            unidadBase: l.producto.unidad_base.codigo,
            decimales: l.producto.unidad_base.decimales,
            controlaSerie: l.producto.controla_serie,
            referenciaProveedor: referencias.get(l.producto_id) ?? null,
          },
          presentacion: { id: l.producto_unidad.id, codigo: l.producto_unidad.unidad.codigo, factor: l.producto_unidad.factor_a_base.toString() },
          cantidad: l.cantidad.toString(),
          cantidadBase: l.cantidad_base.toString(),
          cantidadRecibidaBase: l.cantidad_recibida_base.toString(),
          costoUnitario: l.costo_unitario.toString(),
          descuentoPct: l.descuento_pct.toString(),
          impuesto: l.impuesto ? { codigo: l.impuesto.codigo, tarifaPct: l.impuesto.tarifa_pct.toString() } : null,
          subtotal: v.subtotal.toString(),
          valorImpuesto: v.impuesto.toString(),
          total: v.total.toString(),
        };
      }),
    };
  }

  async lineasSugeridas(proveedorId: string | null, productoIds: readonly string[]): Promise<LineaSugerida[]> {
    const c = this.prisma.cliente;
    const [productos, asociados] = await Promise.all([
      c.producto.findMany({
        where: { id: { in: [...productoIds] } },
        select: {
          id: true,
          sku: true,
          nombre: true,
          estado: true,
          es_kit: true,
          controla_serie: true,
          cpp: true,
          costo_ultimo: true,
          unidad_base: { select: { codigo: true, decimales: true } },
          impuesto: { select: { codigo: true, tarifa_pct: true } },
          producto_unidads: {
            where: { es_compra: true, estado: 'ACTIVO' },
            select: { id: true, factor_a_base: true, unidad: { select: { codigo: true } } },
          },
        },
      }),
      proveedorId
        ? c.proveedorProducto.findMany({ where: { proveedor_id: proveedorId, producto_id: { in: [...productoIds] } } })
        : Promise.resolve([]),
    ]);
    const porProducto = new Map(asociados.map((a) => [a.producto_id, a]));
    const orden = new Map(productoIds.map((id, i) => [id, i]));
    return productos
      .sort((a, b) => (orden.get(a.id) ?? 0) - (orden.get(b.id) ?? 0))
      .map((p) => {
        const a = porProducto.get(p.id);
        const [costoBase, origenCosto] = a && dec(a.ultimo_costo).gt(0)
          ? [a.ultimo_costo, 'PROVEEDOR' as const]
          : dec(p.costo_ultimo).gt(0)
            ? [p.costo_ultimo, 'ULTIMA_COMPRA' as const]
            : dec(p.cpp).gt(0)
              ? [p.cpp, 'CPP' as const]
              : [null, 'SIN_COSTO' as const];
        return {
          producto: {
            id: p.id,
            sku: p.sku,
            nombre: p.nombre,
            unidadBase: p.unidad_base.codigo,
            decimales: p.unidad_base.decimales,
            estado: p.estado,
            esKit: p.es_kit,
            controlaSerie: p.controla_serie,
          },
          impuesto: p.impuesto ? { codigo: p.impuesto.codigo, tarifaPct: p.impuesto.tarifa_pct.toString() } : null,
          presentaciones: p.producto_unidads
            .map((u) => ({ id: u.id, codigo: u.unidad.codigo, factor: u.factor_a_base.toString() }))
            .sort((x, y) => Number(y.factor) - Number(x.factor)),
          referenciaProveedor: a?.referencia_proveedor ?? null,
          costoBase: costoBase?.toString() ?? '0',
          origenCosto,
        };
      });
  }
}

/** Rechazo controlado dentro de una transacción (revierte y se devuelve como error de dominio). */
class RechazoOc extends Error {
  constructor(readonly error: DomainError) {
    super(error.mensaje);
  }
}
const capturarRechazo = (e: unknown): Result<never, DomainError> => {
  if (e instanceof RechazoOc) return err(e.error);
  throw e;
};