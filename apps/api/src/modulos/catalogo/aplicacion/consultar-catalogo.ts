import { Inject, Injectable } from '@nestjs/common';
import type { FiltroProductos, LecturaCodigo, MaestrosCatalogo, ProductoDetalle, ResultadoProductos } from '@nohemi/contracts';
import { type AsyncResult, type DomainError, domainError, err, ok } from '@nohemi/domain-core';
import type { z } from 'zod';
import { rutasCategorias } from '../dominio/catalogo';
import { type FilaCategoria, MAESTROS, type MaestrosRepositorio, PRODUCTOS, type ProductosRepositorio } from './puertos';

/** RF-05 · Lectura del catálogo: maestros, búsqueda de mostrador, ficha y lectura de escáner. */
@Injectable()
export class ConsultarCatalogo {
  constructor(
    @Inject(MAESTROS) private readonly maestros: MaestrosRepositorio,
    @Inject(PRODUCTOS) private readonly productos: ProductosRepositorio,
  ) {}

  async listarMaestros(): Promise<MaestrosCatalogo> {
    const [marcas, categorias, unidades, impuestos] = await Promise.all([
      this.maestros.listarMarcas(),
      this.maestros.listarCategorias(),
      this.maestros.listarUnidades(),
      this.maestros.listarImpuestos(),
    ]);
    const rutas = rutasCategorias(categorias);
    return {
      marcas,
      categorias: categorias
        .map(({ productosActivos: _, ...c }) => ({ ...c, ruta: rutas.get(c.id)?.ruta ?? c.nombre, nivel: rutas.get(c.id)?.nivel ?? 1 }))
        .sort((a, b) => a.ruta.localeCompare(b.ruta, 'es')),
      unidades,
      impuestos,
    };
  }

  async buscar(filtro: z.output<typeof FiltroProductos>): Promise<ResultadoProductos> {
    const [{ filas, hayMas }, rutas] = await Promise.all([this.productos.buscar(filtro), this.rutas()]);
    return { elementos: filas.map((f) => ({ ...f, categoria: { ...f.categoria, ruta: rutas.get(f.categoria.id) ?? f.categoria.nombre } })), hayMas };
  }

  async detalle(id: string): AsyncResult<ProductoDetalle, DomainError> {
    const [d, rutas] = await Promise.all([this.productos.detalle(id), this.rutas()]);
    if (!d) return err(domainError('NO_ENCONTRADO', 'El producto no existe'));
    return ok({ ...d, categoria: { ...d.categoria, ruta: rutas.get(d.categoria.id) ?? d.categoria.nombre } });
  }

  /** Lectura del escáner en mostrador o bodega: primero código de barras, luego SKU. */
  async porCodigo(codigo: string): AsyncResult<LecturaCodigo, DomainError> {
    const hallado = await this.productos.porCodigo(codigo.trim());
    if (!hallado) return err(domainError('NO_ENCONTRADO', `No hay ningún producto con el código ${codigo.trim()}`));
    const [fila, rutas] = await Promise.all([this.productos.resumen(hallado.productoId), this.rutas()]);
    if (!fila) return err(domainError('NO_ENCONTRADO', 'El producto no existe'));
    return ok({
      producto: { ...fila, categoria: { ...fila.categoria, ruta: rutas.get(fila.categoria.id) ?? fila.categoria.nombre } },
      presentacion: hallado.presentacion,
    });
  }

  private async rutas(): Promise<Map<string, string>> {
    const categorias: FilaCategoria[] = await this.maestros.listarCategorias();
    return new Map([...rutasCategorias(categorias).entries()].map(([id, r]) => [id, r.ruta]));
  }
}