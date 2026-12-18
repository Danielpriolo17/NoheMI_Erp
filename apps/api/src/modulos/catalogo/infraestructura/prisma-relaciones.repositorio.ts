import { Injectable } from '@nestjs/common';
import type { ProductoRef, TipoRelacion } from '@nohemi/contracts';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import type { RelacionesActuales } from '../dominio/catalogo';
import type { RelacionesRepositorio } from '../aplicacion/puertos';
import { cargarRefs } from './prisma-productos.repositorio';

/** RF-05 · Sustitutos (recíprocos) y complementarios (en un sentido), con prioridad. */
@Injectable()
export class PrismaRelacionesRepositorio implements RelacionesRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  private filas(productoId: string) {
    return this.prisma.cliente.productoRelacion.findMany({
      where: { producto_id: productoId },
      select: { relacionado_id: true, tipo: true },
      orderBy: [{ prioridad: 'asc' }, { relacionado_id: 'asc' }],
    });
  }

  async listar(productoId: string): Promise<{ sustitutos: ProductoRef[]; complementarios: ProductoRef[] }> {
    const filas = await this.filas(productoId);
    const refs = await cargarRefs(this.prisma.cliente, filas.map((f) => f.relacionado_id));
    const de = (tipo: TipoRelacion) => filas.filter((f) => f.tipo === tipo).flatMap((f) => refs.get(f.relacionado_id) ?? []);
    return { sustitutos: de('SUSTITUTO'), complementarios: de('COMPLEMENTARIO') };
  }

  async actuales(productoId: string): Promise<RelacionesActuales> {
    const filas = await this.filas(productoId);
    const de = (tipo: TipoRelacion) => filas.filter((f) => f.tipo === tipo).map((f) => f.relacionado_id);
    return { SUSTITUTO: de('SUSTITUTO'), COMPLEMENTARIO: de('COMPLEMENTARIO') };
  }

  producto(id: string): Promise<{ id: string; sku: string; estado: string } | null> {
    return this.prisma.cliente.producto.findUnique({ where: { id }, select: { id: true, sku: true, estado: true } });
  }

  contarSustitutos(productoId: string): Promise<number> {
    return this.prisma.cliente.productoRelacion.count({ where: { producto_id: productoId, tipo: 'SUSTITUTO' } });
  }

  async agregar(origenId: string, destinoId: string, tipo: TipoRelacion): Promise<void> {
    await this.prisma.cliente.$transaction(async (tx) => {
      // Cada vínculo nuevo queda al final de la lista de prioridad
      const siguiente = async (productoId: string) =>
        ((await tx.productoRelacion.aggregate({ where: { producto_id: productoId, tipo }, _max: { prioridad: true } }))._max.prioridad ?? -1) + 1;
      await tx.productoRelacion.create({ data: { producto_id: origenId, relacionado_id: destinoId, tipo, prioridad: await siguiente(origenId) } });
      if (tipo === 'SUSTITUTO') {
        const inverso = { producto_id: destinoId, relacionado_id: origenId, tipo };
        const existe = await tx.productoRelacion.findUnique({ where: { producto_id_relacionado_id_tipo: inverso } });
        if (!existe) await tx.productoRelacion.create({ data: { ...inverso, prioridad: await siguiente(destinoId) } });
      }
    });
  }

  async quitar(origenId: string, destinoId: string, tipo: TipoRelacion): Promise<boolean> {
    return this.prisma.cliente.$transaction(async (tx) => {
      const { count } = await tx.productoRelacion.deleteMany({ where: { producto_id: origenId, relacionado_id: destinoId, tipo } });
      if (count > 0 && tipo === 'SUSTITUTO') {
        await tx.productoRelacion.deleteMany({ where: { producto_id: destinoId, relacionado_id: origenId, tipo } });
      }
      return count > 0;
    });
  }

  async ordenar(origenId: string, tipo: TipoRelacion, ids: readonly string[]): Promise<void> {
    await this.prisma.cliente.$transaction(
      ids.map((id, prioridad) =>
        this.prisma.cliente.productoRelacion.update({
          where: { producto_id_relacionado_id_tipo: { producto_id: origenId, relacionado_id: id, tipo } },
          data: { prioridad },
        }),
      ),
    );
  }
}