import { Injectable } from '@nestjs/common';
import type { CertificadoSerie, EstadoSerie, SerieResumen } from '@nohemi/contracts';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import type { SeriesRepositorio } from '../aplicacion/puertos';

const resumen = {
  id: true,
  numero: true,
  estado: true,
  garantia_hasta: true,
  producto: { select: { id: true, sku: true, nombre: true, garantia_dias: true } },
  bodega: { select: { id: true, codigo: true, nombre: true } },
} as const;

/** RF-09 · Consulta de series y su historia inalterable. */
@Injectable()
export class PrismaSeriesRepositorio implements SeriesRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  async listar(f: { q?: string | undefined; productoId?: string | undefined; estado?: string | undefined }, limite: number): Promise<SerieResumen[]> {
    const q = f.q?.trim().toUpperCase();
    const filas = await this.prisma.cliente.serie.findMany({
      where: {
        ...(q ? { numero: { startsWith: q } } : {}),
        ...(f.productoId ? { producto_id: f.productoId } : {}),
        ...(f.estado ? { estado: f.estado as EstadoSerie } : {}),
      },
      select: resumen,
      orderBy: [{ numero: 'asc' }],
      take: limite,
    });
    return filas.map((s) => ({
      id: s.id,
      numero: s.numero,
      producto: { id: s.producto.id, sku: s.producto.sku, nombre: s.producto.nombre, garantiaDias: s.producto.garantia_dias },
      estado: s.estado,
      bodega: s.bodega,
      garantiaHasta: s.garantia_hasta?.toISOString().slice(0, 10) ?? null,
    }));
  }

  async certificado(id: string): Promise<Omit<CertificadoSerie, 'emitidoEn'> | null> {
    const s = await this.prisma.cliente.serie.findUnique({
      where: { id },
      select: {
        ...resumen,
        producto: { select: { id: true, sku: true, nombre: true, garantia_dias: true, referencia_fabricante: true, marca: { select: { nombre: true } } } },
        bodega: { select: { id: true, codigo: true, nombre: true, sucursal: { select: { nombre: true, direccion: true, ciudad: true, telefono: true } } } },
        movimientos: {
          select: {
            creado_en: true,
            estado_anterior: true,
            estado_nuevo: true,
            documento_tipo: true,
            documento_id: true,
            documento_numero: true,
            bodega: { select: { id: true, codigo: true, nombre: true, sucursal: { select: { nombre: true, direccion: true, ciudad: true, telefono: true } } } },
            usuario: { select: { nombre_completo: true } },
          },
          orderBy: { id: 'asc' },
        },
      },
    });
    if (!s) return null;
    // La sede del certificado: donde está la serie o, si ya salió, donde tuvo su último movimiento
    const sede = s.bodega?.sucursal ?? [...s.movimientos].reverse().find((m) => m.bodega)?.bodega?.sucursal ?? null;
    return {
      id: s.id,
      numero: s.numero,
      producto: { id: s.producto.id, sku: s.producto.sku, nombre: s.producto.nombre, garantiaDias: s.producto.garantia_dias },
      marca: s.producto.marca?.nombre ?? null,
      referenciaFabricante: s.producto.referencia_fabricante,
      estado: s.estado,
      bodega: s.bodega ? { id: s.bodega.id, codigo: s.bodega.codigo, nombre: s.bodega.nombre } : null,
      garantiaHasta: s.garantia_hasta?.toISOString().slice(0, 10) ?? null,
      sucursal: sede,
      movimientos: s.movimientos.map((m) => ({
        fecha: m.creado_en.toISOString(),
        estadoAnterior: m.estado_anterior,
        estadoNuevo: m.estado_nuevo,
        bodega: m.bodega ? { id: m.bodega.id, codigo: m.bodega.codigo, nombre: m.bodega.nombre } : null,
        documento: { tipo: m.documento_tipo, id: m.documento_id, numero: m.documento_numero },
        usuario: m.usuario.nombre_completo,
      })),
    };
  }
}