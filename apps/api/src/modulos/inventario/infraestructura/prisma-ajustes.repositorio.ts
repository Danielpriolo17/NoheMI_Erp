import { Injectable } from '@nestjs/common';
import { Prisma } from '@nohemi/db';
import { type DomainError, type Result, dec, err, ok } from '@nohemi/domain-core';
import { traducirErrorBaseDatos } from '../../../comun/errores/errores-base-datos';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import type {
  AjustesRepositorio, CabeceraAjuste, CambioSerie, DocumentoKardex, FilaAjusteDetalle, FilaAjusteResumen, MovimientoPlaneado, NuevoAjustePersistible,
  ProductoParaAjuste,
} from '../aplicacion/puertos';
import type { MotivoAjusteManual, SerieRegistrada } from '../dominio/ajustes';
import { RechazoTransaccion, registrarMovimientos } from './motor-kardex';

const incluirCabecera = {
  bodega: { select: { id: true, codigo: true, nombre: true } },
  solicitado_por: { select: { id: true, nombre_completo: true } },
  aprobado_por: { select: { id: true, nombre_completo: true } },
} as const;

type FilaCabecera = Prisma.AjusteInventarioGetPayload<{ include: typeof incluirCabecera }>;

/** Fecha de la decisión: aprobado_en; para rechazos y anulaciones, la del evento de auditoría. */
const comun = (a: FilaCabecera, decididoEn: Date | null) => ({
  id: a.id,
  numero: a.numero,
  bodega: a.bodega,
  motivo: a.motivo as MotivoAjusteManual,
  estado: a.estado,
  justificacion: a.justificacion,
  solicitadoPor: { id: a.solicitado_por.id, nombre: a.solicitado_por.nombre_completo },
  aprobadoPor: a.aprobado_por ? { id: a.aprobado_por.id, nombre: a.aprobado_por.nombre_completo } : null,
  creadoEn: a.creado_en.toISOString(),
  decididoEn: (a.aprobado_en ?? decididoEn)?.toISOString() ?? null,
});

@Injectable()
export class PrismaAjustesRepositorio implements AjustesRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  async contexto(bodegaId: string, productoIds: readonly string[], series: readonly { productoId: string; numero: string }[]) {
    const c = this.prisma.cliente;
    const [productos, conMovimientos, existentes] = await Promise.all([
      c.producto.findMany({
        where: { id: { in: [...productoIds] } },
        select: {
          id: true,
          sku: true,
          estado: true,
          es_kit: true,
          controla_serie: true,
          cpp: true,
          unidad_base_id: true,
          unidad_base: { select: { decimales: true } },
          producto_unidads: { where: { estado: 'ACTIVO' }, select: { id: true, unidad_id: true, factor_a_base: true } },
        },
      }),
      c.kardexMovimiento.findMany({ where: { bodega_id: bodegaId, producto_id: { in: [...productoIds] } }, distinct: ['producto_id'], select: { producto_id: true } }),
      series.length
        ? c.serie.findMany({
            where: { OR: series.map((s) => ({ producto_id: s.productoId, numero: s.numero })) },
            select: { producto_id: true, numero: true, estado: true, bodega_id: true },
          })
        : Promise.resolve([]),
    ]);
    const movidos = new Set(conMovimientos.map((m) => m.producto_id));
    return {
      bodegaId,
      productos: new Map<string, ProductoParaAjuste>(
        productos.map((p) => [
          p.id,
          {
            id: p.id,
            sku: p.sku,
            estado: p.estado,
            esKit: p.es_kit,
            controlaSerie: p.controla_serie,
            decimales: p.unidad_base.decimales,
            conMovimientos: movidos.has(p.id),
            cpp: p.cpp.toString(),
            presentaciones: new Map(p.producto_unidads.map((u) => [u.id, u.factor_a_base.toString()])),
            presentacionBase: p.producto_unidads.find((u) => u.unidad_id === p.unidad_base_id)?.id ?? '',
          },
        ]),
      ),
      series: new Map<string, SerieRegistrada>(
        existentes.map((s) => [`${s.producto_id}|${s.numero}`, { productoId: s.producto_id, numero: s.numero, estado: s.estado, bodegaId: s.bodega_id }]),
      ),
    };
  }

  async crear(d: NuevoAjustePersistible): Promise<{ id: string; numero: string }> {
    return this.prisma.cliente.$transaction(async (tx) => {
      const [{ n }] = (await tx.$queryRaw<{ n: bigint }[]>`SELECT nextval('ajuste_numero_seq') AS n`) as [{ n: bigint }];
      const numero = `AJ-${n.toString().padStart(6, '0')}`;
      const a = await tx.ajusteInventario.create({
        data: {
          numero,
          bodega_id: d.bodegaId,
          motivo: d.motivo,
          justificacion: d.justificacion,
          solicitado_por_id: d.solicitadoPorId,
          fecha_contable: new Date(`${d.fechaContable}T00:00:00Z`),
          ajuste_lineas: {
            create: d.lineas.map((l) => ({ producto_id: l.productoId, cantidad_base: l.cantidadBase, costo_unitario: l.costoUnitario, series: [...l.series] })),
          },
        },
        select: { id: true },
      });
      return { id: a.id, numero };
    });
  }

  async cabecera(id: string): Promise<CabeceraAjuste | null> {
    const a = await this.prisma.cliente.ajusteInventario.findUnique({
      where: { id },
      select: {
        id: true,
        numero: true,
        estado: true,
        motivo: true,
        bodega_id: true,
        solicitado_por_id: true,
        bodega: { select: { sucursal_id: true } },
        ajuste_lineas: { select: { id: true, producto_id: true, cantidad_base: true, costo_unitario: true, series: true, producto: { select: { sku: true, cpp: true } } } },
      },
    });
    if (!a) return null;
    return {
      id: a.id,
      numero: a.numero,
      estado: a.estado,
      motivo: a.motivo as MotivoAjusteManual,
      bodegaId: a.bodega_id,
      sucursalId: a.bodega.sucursal_id,
      solicitadoPorId: a.solicitado_por_id,
      lineas: a.ajuste_lineas.map((l) => ({
        id: l.id,
        productoId: l.producto_id,
        sku: l.producto.sku,
        cpp: l.producto.cpp.toString(),
        cantidadBase: l.cantidad_base.toString(),
        costoUnitario: l.costo_unitario?.toString() ?? null,
        series: l.series,
      })),
    };
  }

  private async decisiones(ids: readonly string[]): Promise<Map<string, { en: Date; motivo: string | null }>> {
    if (ids.length === 0) return new Map();
    const eventos = await this.prisma.cliente.eventoAuditoria.findMany({
      where: { entidad: 'ajuste_inventario', entidad_id: { in: [...ids] }, accion: { in: ['RECHAZAR', 'ANULAR'] } },
      select: { entidad_id: true, ocurrido_en: true, valor_nuevo: true },
      orderBy: { id: 'desc' },
    });
    const r = new Map<string, { en: Date; motivo: string | null }>();
    for (const e of eventos) {
      if (!e.entidad_id || r.has(e.entidad_id)) continue;
      const motivo = (e.valor_nuevo as { motivo?: unknown } | null)?.motivo;
      r.set(e.entidad_id, { en: e.ocurrido_en, motivo: typeof motivo === 'string' ? motivo : null });
    }
    return r;
  }

  async detalle(id: string): Promise<FilaAjusteDetalle | null> {
    const a = await this.prisma.cliente.ajusteInventario.findUnique({
      where: { id },
      include: {
        ...incluirCabecera,
        conteo: { select: { id: true, numero: true } },
        ajuste_lineas: {
          select: {
            id: true,
            cantidad_base: true,
            costo_unitario: true,
            series: true,
            producto: {
              select: { id: true, sku: true, nombre: true, cpp: true, controla_serie: true, unidad_base: { select: { codigo: true, decimales: true } } },
            },
          },
          orderBy: { producto: { nombre: 'asc' } },
        },
      },
    });
    if (!a) return null;
    const [saldos, decision] = await Promise.all([
      this.prisma.cliente.inventarioSaldo.findMany({
        where: { bodega_id: a.bodega_id, producto_id: { in: a.ajuste_lineas.map((l) => l.producto.id) } },
        select: { producto_id: true, disponible: true },
      }),
      this.decisiones([a.id]),
    ]);
    const disponible = new Map(saldos.map((s) => [s.producto_id, s.disponible.toString()]));
    const d = decision.get(a.id);
    return {
      ...comun(a, d?.en ?? null),
      motivoRechazo: a.estado === 'RECHAZADO' ? (d?.motivo ?? null) : null,
      conteo: a.conteo ? { id: a.conteo.id, numero: a.conteo.numero } : null,
      lineas: a.ajuste_lineas.map((l) => ({
        id: l.id,
        producto: { id: l.producto.id, sku: l.producto.sku, nombre: l.producto.nombre, unidadBase: l.producto.unidad_base, controlaSerie: l.producto.controla_serie },
        cantidadBase: l.cantidad_base.toString(),
        series: l.series,
        costoUnitario: l.costo_unitario?.toString() ?? null,
        cpp: l.producto.cpp.toString(),
        disponible: disponible.get(l.producto.id) ?? '0',
      })),
    };
  }

  async listar(
    f: { estado?: 'PENDIENTE' | 'APROBADO' | 'RECHAZADO' | 'ANULADO' | undefined; bodegaId?: string | undefined; limite: number; desde: number },
    soloDe: string | null,
  ): Promise<{ filas: FilaAjusteResumen[]; hayMas: boolean }> {
    const filas = await this.prisma.cliente.ajusteInventario.findMany({
      where: {
        ...(f.estado ? { estado: f.estado } : {}),
        ...(f.bodegaId ? { bodega_id: f.bodegaId } : {}),
        ...(soloDe ? { solicitado_por_id: soloDe } : {}),
      },
      include: { ...incluirCabecera, ajuste_lineas: { select: { cantidad_base: true, costo_unitario: true } } },
      // Primero lo que espera decisión
      orderBy: [{ creado_en: 'desc' }],
      take: f.limite + 1,
      skip: f.desde,
    });
    const pagina = filas.slice(0, f.limite);
    const decisiones = await this.decisiones(pagina.filter((a) => a.estado === 'RECHAZADO' || a.estado === 'ANULADO').map((a) => a.id));
    return {
      hayMas: filas.length > f.limite,
      filas: pagina.map((a) => ({
        ...comun(a, decisiones.get(a.id)?.en ?? null),
        lineas: a.ajuste_lineas.length,
        // Impacto neto: entradas suman, salidas restan
        valorTotal: a.ajuste_lineas.some((l) => l.costo_unitario === null)
          ? null
          : a.ajuste_lineas.reduce((t, l) => t.plus(dec(l.cantidad_base.toString()).times(dec((l.costo_unitario as Prisma.Decimal).toString()))), dec(0)).toDecimalPlaces(2).toString(),
      })),
    };
  }

  async cerrar(id: string, estado: 'RECHAZADO' | 'ANULADO', usuarioId: string): Promise<boolean> {
    const { count } = await this.prisma.cliente.ajusteInventario.updateMany({
      where: { id, estado: 'PENDIENTE' },
      // Quien rechaza queda como «decisor»; una anulación la hace el propio solicitante
      data: { estado, ...(estado === 'RECHAZADO' ? { aprobado_por_id: usuarioId } : {}) },
    });
    return count === 1;
  }

  async aprobar(
    id: string,
    aprobadorId: string,
    documento: DocumentoKardex,
    ahora: Date,
    lineas: readonly { readonly lineaId: string; readonly movimiento: MovimientoPlaneado }[],
    series: readonly CambioSerie[],
  ): Promise<Result<void, DomainError>> {
    try {
      await this.prisma.cliente.$transaction(
        async (tx) => {
          const [a] = await tx.$queryRaw<{ estado: string }[]>`SELECT "estado" FROM "ajuste_inventario" WHERE "id" = ${id}::uuid FOR UPDATE`;
          if (a?.estado !== 'PENDIENTE') throw new RechazoTransaccion({ codigo: 'TRANSICION_INVALIDA', mensaje: 'El ajuste ya fue decidido por otro usuario' });

          const resultados = await registrarMovimientos(tx, documento, lineas.map((l) => l.movimiento));
          // Cada línea queda con el costo al que entró o salió del Kardex
          for (const [i, l] of lineas.entries()) {
            await tx.ajusteLinea.update({ where: { id: l.lineaId }, data: { costo_unitario: resultados[i]?.costoUnitario as string } });
          }
          for (const s of series) {
            const previa = await tx.serie.findUnique({ where: { producto_id_numero: { producto_id: s.productoId, numero: s.numero } }, select: { id: true, estado: true } });
            const serie = previa
              ? await tx.serie.update({ where: { id: previa.id }, data: { estado: s.estadoNuevo, bodega_id: s.bodegaId }, select: { id: true } })
              : await tx.serie.create({ data: { producto_id: s.productoId, numero: s.numero, estado: s.estadoNuevo, bodega_id: s.bodegaId }, select: { id: true } });
            await tx.serieMovimiento.create({
              data: {
                serie_id: serie.id,
                estado_anterior: previa?.estado ?? null,
                estado_nuevo: s.estadoNuevo,
                bodega_id: s.bodegaId ?? lineas.find((l) => l.movimiento.productoId === s.productoId)?.movimiento.bodegaId ?? null,
                documento_tipo: documento.tipo,
                documento_id: documento.id,
                documento_numero: documento.numero,
                usuario_id: documento.usuarioId,
              },
            });
          }
          await tx.ajusteInventario.update({
            where: { id },
            data: { estado: 'APROBADO', aprobado_por_id: aprobadorId, aprobado_en: ahora, fecha_contable: new Date(`${documento.fechaContable}T00:00:00Z`) },
          });
        },
        { timeout: 30_000, maxWait: 10_000 },
      );
      return ok(undefined);
    } catch (e) {
      if (e instanceof RechazoTransaccion) return err(e.error);
      const traducido = traducirErrorBaseDatos(e);
      if (traducido) return err(traducido);
      throw e;
    }
  }
}