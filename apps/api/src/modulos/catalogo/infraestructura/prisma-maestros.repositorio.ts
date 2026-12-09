import { Injectable } from '@nestjs/common';
import type { EstadoRegistro, Impuesto, Marca, UnidadMedida } from '@nohemi/contracts';
import { Prisma } from '@nohemi/db';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import type { DatosCategoria, FilaCategoria, MaestrosRepositorio } from '../aplicacion/puertos';

const datosCategoria = (d: DatosCategoria) => ({
  nombre: d.nombre,
  padre_id: d.padreId,
  tope_merma_pct: new Prisma.Decimal(d.topeMermaPct),
  margen_minimo_pct: new Prisma.Decimal(d.margenMinimoPct),
  tolerancia_conteo_pct: new Prisma.Decimal(d.toleranciaConteoPct),
});

@Injectable()
export class PrismaMaestrosRepositorio implements MaestrosRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  async listarMarcas(): Promise<Marca[]> {
    const filas = await this.prisma.cliente.marca.findMany({ orderBy: { nombre: 'asc' }, include: { _count: { select: { productos: true } } } });
    return filas.map((m) => ({ id: m.id, nombre: m.nombre, estado: m.estado, productos: m._count.productos }));
  }

  async listarCategorias(): Promise<FilaCategoria[]> {
    const [filas, activos] = await Promise.all([
      this.prisma.cliente.categoria.findMany({ include: { _count: { select: { productos: true } } } }),
      this.prisma.cliente.producto.groupBy({ by: ['categoria_id'], where: { estado: 'ACTIVO' }, _count: { _all: true } }),
    ]);
    const porCategoria = new Map(activos.map((a) => [a.categoria_id, a._count._all]));
    return filas.map((c) => ({
      id: c.id,
      codigo: c.codigo,
      nombre: c.nombre,
      padreId: c.padre_id,
      topeMermaPct: c.tope_merma_pct.toString(),
      margenMinimoPct: c.margen_minimo_pct.toString(),
      toleranciaConteoPct: c.tolerancia_conteo_pct.toString(),
      estado: c.estado,
      productos: c._count.productos,
      productosActivos: porCategoria.get(c.id) ?? 0,
    }));
  }

  listarUnidades(): Promise<UnidadMedida[]> {
    return this.prisma.cliente.unidadMedida.findMany({ orderBy: { codigo: 'asc' }, select: { id: true, codigo: true, nombre: true, decimales: true } });
  }

  async listarImpuestos(): Promise<Impuesto[]> {
    const filas = await this.prisma.cliente.impuesto.findMany({ where: { tipo: 'IVA', estado: 'ACTIVO' }, orderBy: { tarifa_pct: 'desc' } });
    return filas.map((i) => ({ id: i.id, codigo: i.codigo, nombre: i.nombre, tarifaPct: i.tarifa_pct.toString() }));
  }

  async existeMarca(nombre: string, excluirId?: string): Promise<boolean> {
    const n = await this.prisma.cliente.marca.count({ where: { nombre: { equals: nombre, mode: 'insensitive' }, ...(excluirId ? { id: { not: excluirId } } : {}) } });
    return n > 0;
  }

  crearMarca(nombre: string): Promise<{ id: string }> {
    return this.prisma.cliente.marca.create({ data: { nombre }, select: { id: true } });
  }

  async actualizarMarca(id: string, nombre: string, estado: EstadoRegistro): Promise<boolean> {
    return (await this.prisma.cliente.marca.updateMany({ where: { id }, data: { nombre, estado } })).count === 1;
  }

  async existeCategoria(codigo: string): Promise<boolean> {
    return (await this.prisma.cliente.categoria.count({ where: { codigo } })) > 0;
  }

  crearCategoria(codigo: string, d: DatosCategoria): Promise<{ id: string }> {
    return this.prisma.cliente.categoria.create({ data: { codigo, ...datosCategoria(d) }, select: { id: true } });
  }

  async actualizarCategoria(id: string, d: DatosCategoria & { readonly estado: EstadoRegistro }): Promise<void> {
    await this.prisma.cliente.categoria.update({ where: { id }, data: { ...datosCategoria(d), estado: d.estado } });
  }

  async existeUnidad(codigo: string): Promise<boolean> {
    return (await this.prisma.cliente.unidadMedida.count({ where: { codigo } })) > 0;
  }

  crearUnidad(d: { codigo: string; nombre: string; decimales: number }): Promise<{ id: string }> {
    return this.prisma.cliente.unidadMedida.create({ data: d, select: { id: true } });
  }
}