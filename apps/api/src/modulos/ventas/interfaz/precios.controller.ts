import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Req } from '@nestjs/common';
import {
  AjusteMasivo, type AjusteMasivoValidado, CambiosPrecio, EdicionListaPrecio, type EdicionListaPrecioValidada, type EscalasDescuento, FiltroPreciosLista,
  type HistorialPrecio, type IdCreado, type Liquidacion, type ListasPrecios, NuevaEscala, type NuevaEscalaValidada, NuevaListaPrecio, type NuevaListaPrecioValidada,
  type OpcionesListas, type PreciosGuardados, type PreciosLista, SolicitudLiquidacion, type SolicitudLiquidacionValidada, type VistaAjusteMasivo,
} from '@nohemi/contracts';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { desenvolver } from '../../../comun/errores/excepcion-dominio';
import { ValidacionZod } from '../../../comun/http/validacion-zod.pipe';
import type { SesionUsuario } from '../../identidad/dominio/sesion';
import { Enmascarar, RequiereAlgunPermiso, RequierePermiso, SesionActual } from '../../identidad/interfaz/decoradores';
import { AdministrarPrecios } from '../aplicacion/administrar-precios.caso-uso';
import { LiquidarPrecios } from '../aplicacion/liquidar-precios.caso-uso';

/** RBAC por campo: costos y piso a quien ve costos; márgenes a quien ve márgenes. */
const OCULTOS = { 'campo:ver_costos': ['costo', 'precioMinimo'], 'campo:ver_margenes': ['margenPct', 'bajoMargen'] } as const;
const FiltroListas = z.object({ todas: z.enum(['0', '1']).default('0') });

/**
 * RF-12 · Listas de precios («2.1 Costos, márgenes y precios»: consulta el contador, administra
 * gerencia) y liquidación de precios para quien vende, cotiza o factura.
 */
@Controller('ventas')
export class PreciosController {
  constructor(
    private readonly precios: AdministrarPrecios,
    private readonly liquidador: LiquidarPrecios,
  ) {}

  @Get('listas')
  @RequierePermiso('costos:leer')
  listas(@Query(new ValidacionZod(FiltroListas)) f: z.output<typeof FiltroListas>): Promise<ListasPrecios> {
    return this.precios.listas(f.todas === '1');
  }

  @Get('listas/opciones')
  @RequiereAlgunPermiso('cotizaciones:leer', 'facturacion:leer', 'costos:leer')
  opciones(): Promise<OpcionesListas> {
    return this.precios.opciones();
  }

  @Post('listas')
  @RequierePermiso('costos:crear')
  async crear(@Body(new ValidacionZod(NuevaListaPrecio)) d: NuevaListaPrecioValidada, @SesionActual() s: SesionUsuario, @Req() req: FastifyRequest): Promise<IdCreado> {
    return desenvolver(await this.precios.crear(s, d, req.ip));
  }

  @Put('listas/:id')
  @RequierePermiso('costos:editar')
  @HttpCode(204)
  async editar(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(EdicionListaPrecio)) d: EdicionListaPrecioValidada,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    desenvolver(await this.precios.editar(s, id, d, req.ip));
  }

  @Post('listas/:id/predeterminada')
  @RequierePermiso('costos:editar')
  @HttpCode(204)
  async predeterminada(@Param('id', new ParseUUIDPipe()) id: string, @SesionActual() s: SesionUsuario, @Req() req: FastifyRequest): Promise<void> {
    desenvolver(await this.precios.hacerPredeterminada(s, id, req.ip));
  }

  @Get('listas/:id/precios')
  @RequierePermiso('costos:leer')
  @Enmascarar(OCULTOS)
  async preciosLista(@Param('id', new ParseUUIDPipe()) id: string, @Query(new ValidacionZod(FiltroPreciosLista)) f: z.output<typeof FiltroPreciosLista>): Promise<PreciosLista> {
    return desenvolver(await this.precios.precios(id, f));
  }

  @Put('listas/:id/precios')
  @RequierePermiso('costos:editar')
  async guardar(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(CambiosPrecio)) d: CambiosPrecio,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<PreciosGuardados> {
    return desenvolver(await this.precios.guardar(s, id, d, req.ip));
  }

  @Post('listas/:id/ajuste-masivo/vista-previa')
  @RequierePermiso('costos:editar')
  @HttpCode(200)
  async vistaMasiva(@Param('id', new ParseUUIDPipe()) id: string, @Body(new ValidacionZod(AjusteMasivo)) d: AjusteMasivoValidado): Promise<VistaAjusteMasivo> {
    return desenvolver(await this.precios.vistaMasiva(id, d));
  }

  @Post('listas/:id/ajuste-masivo')
  @RequierePermiso('costos:editar')
  @HttpCode(200)
  async aplicarMasivo(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(AjusteMasivo)) d: AjusteMasivoValidado,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<PreciosGuardados> {
    return desenvolver(await this.precios.aplicarMasivo(s, id, d, req.ip));
  }

  @Get('listas/:id/historial/:productoUnidadId')
  @RequierePermiso('costos:leer')
  async historial(@Param('id', new ParseUUIDPipe()) id: string, @Param('productoUnidadId', new ParseUUIDPipe()) pu: string): Promise<HistorialPrecio> {
    return desenvolver(await this.precios.historial(id, pu));
  }

  @Get('listas/:id/escalas')
  @RequierePermiso('costos:leer')
  async escalas(@Param('id', new ParseUUIDPipe()) id: string): Promise<EscalasDescuento> {
    return desenvolver(await this.precios.escalas(id));
  }

  @Post('listas/:id/escalas')
  @RequierePermiso('costos:editar')
  async crearEscala(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(NuevaEscala)) d: NuevaEscalaValidada,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<IdCreado> {
    return desenvolver(await this.precios.crearEscala(s, id, d, req.ip));
  }

  @Delete('listas/:id/escalas/:escalaId')
  @RequierePermiso('costos:editar')
  @HttpCode(204)
  async eliminarEscala(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('escalaId', new ParseUUIDPipe()) escalaId: string,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    desenvolver(await this.precios.eliminarEscala(s, id, escalaId, req.ip));
  }

  @Post('precios/liquidar')
  @RequiereAlgunPermiso('cotizaciones:leer', 'facturacion:leer', 'costos:leer')
  @Enmascarar(OCULTOS)
  @HttpCode(200)
  async liquidar(@Body(new ValidacionZod(SolicitudLiquidacion)) d: SolicitudLiquidacionValidada): Promise<Liquidacion> {
    return desenvolver(await this.liquidador.ejecutar(d));
  }
}