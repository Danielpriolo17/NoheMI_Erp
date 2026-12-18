import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req } from '@nestjs/common';
import {
  type DisponibilidadKit, EdicionCategoria, type EdicionCategoriaValidada, EdicionMarca, EdicionProducto, type EdicionProductoValidada, FiltroProductos,
  type LecturaCodigo, type MaestrosCatalogo, NuevaCategoria, type NuevaCategoriaValidada, NuevaMarca, NuevaRelacion, NuevaUnidad, NuevoProducto,
  type NuevoProductoValidado, OrdenRelaciones, type ProductoDetalle, type RelacionesProducto, type ResultadoProductos, TipoRelacion,
} from '@nohemi/contracts';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { desenvolver } from '../../../comun/errores/excepcion-dominio';
import { ValidacionZod } from '../../../comun/http/validacion-zod.pipe';
import type { SesionUsuario } from '../../identidad/dominio/sesion';
import { Enmascarar, RequierePermiso, SesionActual } from '../../identidad/interfaz/decoradores';
import { AdministrarMaestros } from '../aplicacion/administrar-maestros.caso-uso';
import { AdministrarProductos } from '../aplicacion/administrar-productos.caso-uso';
import { AdministrarRelaciones } from '../aplicacion/administrar-relaciones.caso-uso';
import { ConsultarCatalogo } from '../aplicacion/consultar-catalogo';

/** Sin la capacidad de ver costos, el CPP y el último costo no salen de la API (RBAC por campo). */
const SIN_COSTOS = { 'campo:ver_costos': ['cpp', 'costoUltimo'] } as const;

/** RF-05 / RF-06 · Catálogo ferretero: maestros, productos, presentaciones y códigos. */
@Controller('catalogo')
export class CatalogoController {
  constructor(
    private readonly consultar: ConsultarCatalogo,
    private readonly productos: AdministrarProductos,
    private readonly maestros: AdministrarMaestros,
    private readonly relaciones: AdministrarRelaciones,
  ) {}

  @Get('maestros')
  @RequierePermiso('catalogo:leer')
  listarMaestros(): Promise<MaestrosCatalogo> {
    return this.consultar.listarMaestros();
  }

  @Post('marcas')
  @RequierePermiso('catalogo:crear')
  async crearMarca(@Body(new ValidacionZod(NuevaMarca)) d: NuevaMarca, @SesionActual() s: SesionUsuario, @Req() req: FastifyRequest): Promise<{ id: string }> {
    return desenvolver(await this.maestros.crearMarca(s, d, req.ip));
  }

  @Put('marcas/:id')
  @RequierePermiso('catalogo:editar')
  @HttpCode(204)
  async editarMarca(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(EdicionMarca)) d: EdicionMarca,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    desenvolver(await this.maestros.editarMarca(s, id, d, req.ip));
  }

  @Post('categorias')
  @RequierePermiso('catalogo:crear')
  async crearCategoria(
    @Body(new ValidacionZod(NuevaCategoria)) d: NuevaCategoriaValidada,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<{ id: string }> {
    return desenvolver(await this.maestros.crearCategoria(s, d, req.ip));
  }

  @Put('categorias/:id')
  @RequierePermiso('catalogo:editar')
  @HttpCode(204)
  async editarCategoria(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(EdicionCategoria)) d: EdicionCategoriaValidada,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    desenvolver(await this.maestros.editarCategoria(s, id, d, req.ip));
  }

  @Post('unidades')
  @RequierePermiso('catalogo:crear')
  async crearUnidad(
    @Body(new ValidacionZod(NuevaUnidad)) d: z.output<typeof NuevaUnidad>,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<{ id: string }> {
    return desenvolver(await this.maestros.crearUnidad(s, d, req.ip));
  }

  /** Búsqueda de mostrador: texto libre (nombre, SKU, referencia, marca, categoría, atributos) o código exacto. */
  @Get('productos')
  @RequierePermiso('catalogo:leer')
  @Enmascarar(SIN_COSTOS)
  buscar(@Query(new ValidacionZod(FiltroProductos)) f: z.output<typeof FiltroProductos>): Promise<ResultadoProductos> {
    return this.consultar.buscar(f);
  }

  @Get('productos/:id')
  @RequierePermiso('catalogo:leer')
  @Enmascarar(SIN_COSTOS)
  async detalle(@Param('id', new ParseUUIDPipe()) id: string): Promise<ProductoDetalle> {
    return desenvolver(await this.consultar.detalle(id));
  }

  /** RF-07 · Kits vendibles por bodega según el componente más escaso. */
  @Get('productos/:id/disponibilidad-kit')
  @RequierePermiso('catalogo:leer')
  async disponibilidadKit(@Param('id', new ParseUUIDPipe()) id: string): Promise<DisponibilidadKit> {
    return desenvolver(await this.consultar.disponibilidadKit(id));
  }

  @Get('productos/:id/relaciones')
  @RequierePermiso('catalogo:leer')
  async relacionesDe(@Param('id', new ParseUUIDPipe()) id: string): Promise<RelacionesProducto> {
    return desenvolver(await this.consultar.relacionesDe(id));
  }

  @Post('productos/:id/relaciones')
  @RequierePermiso('catalogo:editar')
  @HttpCode(204)
  async vincular(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(NuevaRelacion)) d: NuevaRelacion,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    desenvolver(await this.relaciones.agregar(s, id, d, req.ip));
  }

  @Put('productos/:id/relaciones/:tipo/orden')
  @RequierePermiso('catalogo:editar')
  @HttpCode(204)
  async ordenarVinculos(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('tipo', new ValidacionZod(TipoRelacion)) tipo: TipoRelacion,
    @Body(new ValidacionZod(OrdenRelaciones)) d: OrdenRelaciones,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    desenvolver(await this.relaciones.ordenar(s, id, tipo, d.ids, req.ip));
  }

  @Delete('productos/:id/relaciones/:tipo/:relacionadoId')
  @RequierePermiso('catalogo:editar')
  @HttpCode(204)
  async desvincular(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('tipo', new ValidacionZod(TipoRelacion)) tipo: TipoRelacion,
    @Param('relacionadoId', new ParseUUIDPipe()) relacionadoId: string,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    desenvolver(await this.relaciones.quitar(s, id, tipo, relacionadoId, req.ip));
  }

  /** Lectura de escáner: código de barras o SKU exacto. */
  @Get('codigo/:codigo')
  @RequierePermiso('catalogo:leer')
  @Enmascarar(SIN_COSTOS)
  async porCodigo(@Param('codigo') codigo: string): Promise<LecturaCodigo> {
    return desenvolver(await this.consultar.porCodigo(codigo));
  }

  @Post('productos')
  @RequierePermiso('catalogo:crear')
  async crear(@Body(new ValidacionZod(NuevoProducto)) d: NuevoProductoValidado, @SesionActual() s: SesionUsuario, @Req() req: FastifyRequest): Promise<{ id: string }> {
    return desenvolver(await this.productos.crear(s, d, req.ip));
  }

  @Put('productos/:id')
  @RequierePermiso('catalogo:editar')
  @HttpCode(204)
  async editar(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(EdicionProducto)) d: EdicionProductoValidada,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    desenvolver(await this.productos.editar(s, id, d, req.ip));
  }
}