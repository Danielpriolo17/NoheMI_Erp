import { Injectable } from '@nestjs/common';
import { Prisma } from '@nohemi/db';
import { type DomainError, type Result, err, ok } from '@nohemi/domain-core';
import { traducirErrorBaseDatos } from '../../../comun/errores/errores-base-datos';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import type { ContextoMermaPersistido, MermasRepositorio } from '../aplicacion/puertos';
import { RechazoTransaccion, registrarMovimientos } from './motor-kardex';

/** CB-05 · Mermas de corte: documento, Kardex y control mensual por SKU. */
@Injectable()
export class PrismaMermasRepositorio implements MermasRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  async contexto(productoId: string, presentacionId: string | null, periodo: number): Promise<ContextoMermaPersistido | null> {
    const c = this.prisma.cliente;
    const [p, empaque, mes] = await Promise.all([
      c.producto.findUnique({
        where: { id: productoId },
        select: {
          sku: true,
          es_kit: true,
          controla_serie: true,
          estado: true,
          unidad_base: { select: { codigo: true, decimales: true } },
          categoria: { select: { nombre: true, tope_merma_pct: true } },
        },
      }),
      presentacionId
        ? c.productoUnidad.findFirst({
            where: { id: presentacionId, producto_id: productoId, estado: 'ACTIVO' },
            select: { factor_a_base: true, unidad: { select: { codigo: true } } },
          })
        : Promise.resolve(null),
      c.mermaMensual.findUnique({ where: { producto_id_periodo: { producto_id: productoId, periodo } } }),
    ]);
    if (!p) return null;
    return {
      producto: {
        sku: p.sku,
        esKit: p.es_kit,
        controlaSerie: p.controla_serie,
        estado: p.estado,
        decimales: p.unidad_base.decimales,
        unidadBase: p.unidad_base.codigo,
        categoria: p.categoria.nombre,
        topePct: p.categoria.tope_merma_pct.toString(),
      },
      empaque: empaque ? { codigo: empaque.unidad.codigo, factor: empaque.factor_a_base.toString() } : null,
      acumulado: {
        salidasMes: mes?.salidas_base.toString() ?? '0',
        mermaMes: mes?.merma_base.toString() ?? '0',
        umbralSuperado: mes?.umbral_superado ?? false,
      },
    };
  }

  async registrar(d: Parameters<MermasRepositorio['registrar']>[0]): Promise<Result<{ id: string; numero: string }, DomainError>> {
    try {
      const r = await this.prisma.cliente.$transaction(
        async (tx) => {
          const [{ n }] = (await tx.$queryRaw<{ n: bigint }[]>`SELECT nextval('ajuste_numero_seq') AS n`) as [{ n: bigint }];
          const numero = `AJ-${n.toString().padStart(6, '0')}`;
          const fecha = new Date(`${d.fechaContable}T00:00:00Z`);
          // Nace pendiente para valorizar la línea al CPP del momento y pasa a aprobado por política CB-05
          const a = await tx.ajusteInventario.create({
            data: {
              numero,
              bodega_id: d.bodegaId,
              motivo: 'MERMA_CORTE',
              justificacion: d.justificacion,
              solicitado_por_id: d.usuarioId,
              fecha_contable: fecha,
              ajuste_lineas: { create: [{ producto_id: d.productoId, cantidad_base: `-${d.cantidad}`, costo_unitario: null }] },
            },
            select: { id: true, ajuste_lineas: { select: { id: true } } },
          });
          const [resultado] = await registrarMovimientos(
            tx,
            { tipo: 'AJUSTE', id: a.id, numero, usuarioId: d.usuarioId, terminalId: d.terminalId, fechaContable: d.fechaContable },
            [{ productoId: d.productoId, bodegaId: d.bodegaId, tipo: 'SALIDA_MERMA_CORTE', naturaleza: 'SALIDA', cantidad: d.cantidad }],
          );
          await tx.ajusteLinea.update({ where: { id: a.ajuste_lineas[0]?.id as string }, data: { costo_unitario: resultado?.costoUnitario as string } });
          await tx.ajusteInventario.update({ where: { id: a.id }, data: { estado: 'APROBADO', aprobado_en: d.ahora } });
          return { id: a.id, numero };
        },
        { timeout: 20_000, maxWait: 10_000 },
      );
      return ok(r);
    } catch (e) {
      if (e instanceof RechazoTransaccion) return err(e.error);
      const traducido = traducirErrorBaseDatos(e);
      if (traducido) return err(traducido);
      throw e;
    }
  }

  async notificarExceso(d: Parameters<MermasRepositorio['notificarExceso']>[0]): Promise<void> {
    await this.prisma.cliente.$transaction([
      // Bloquea nuevas mermas automáticas del SKU en el mes (CB-05)
      this.prisma.cliente.mermaMensual.upsert({
        where: { producto_id_periodo: { producto_id: d.productoId, periodo: d.periodo } },
        create: { producto_id: d.productoId, periodo: d.periodo, umbral_superado: true },
        update: { umbral_superado: true },
      }),
      this.prisma.cliente.alertaAntifraude.create({
        data: {
          tipo: 'MERMA_EXCEDIDA',
          severidad: 'ALTA',
          usuario_sujeto_id: d.usuarioId,
          sucursal_id: d.sucursalId,
          detalle: d.detalle as Prisma.InputJsonValue,
        },
      }),
    ]);
  }

  async acumulado(productoId: string, periodo: number): Promise<{ salidas: string; merma: string }> {
    const m = await this.prisma.cliente.mermaMensual.findUnique({ where: { producto_id_periodo: { producto_id: productoId, periodo } } });
    return { salidas: m?.salidas_base.toString() ?? '0', merma: m?.merma_base.toString() ?? '0' };
  }

  async control(periodo: number, soloExcedidas: boolean) {
    const filas = await this.prisma.cliente.mermaMensual.findMany({
      where: { periodo, ...(soloExcedidas ? { umbral_superado: true } : { OR: [{ merma_base: { gt: 0 } }, { umbral_superado: true }] }) },
      select: {
        salidas_base: true,
        merma_base: true,
        umbral_superado: true,
        producto: {
          select: {
            id: true,
            sku: true,
            nombre: true,
            unidad_base: { select: { codigo: true } },
            categoria: { select: { nombre: true, tope_merma_pct: true } },
          },
        },
      },
      orderBy: [{ umbral_superado: 'desc' }, { merma_base: 'desc' }],
      take: 500,
    });
    return filas.map((f) => ({
      producto: { id: f.producto.id, sku: f.producto.sku, nombre: f.producto.nombre, unidadBase: f.producto.unidad_base.codigo },
      categoria: { nombre: f.producto.categoria.nombre, topeMermaPct: f.producto.categoria.tope_merma_pct.toString() },
      salidas: f.salidas_base.toString(),
      merma: f.merma_base.toString(),
      umbralSuperado: f.umbral_superado,
    }));
  }
}