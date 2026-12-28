import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Req } from '@nestjs/common';
import {
  AnulacionCotizacion, ConversionCotizacion, type ConversionCotizacionValidada, type CotizacionCreada, type CotizacionDetalle, type CotizacionEmitida,
  DatosCotizacion, type DatosCotizacionValidados, EmisionCotizacion, type EmisionCotizacionValidada, EnvioCotizacion, type EnvioCotizacionValidado,
  FiltroCotizaciones, type FiltroCotizacionesValidado, FiltroReporteConversion, type FiltroReporteConversionValidado, type ListaCotizaciones, type OpcionesCotizacion, type PreventaCreada,
  type ReporteConversion, type VistaConversion,
} from '@nohemi/contracts';
import type { FastifyRequest } from 'fastify';
import { desenvolver } from '../../../comun/errores/excepcion-dominio';
import { ValidacionZod } from '../../../comun/http/validacion-zod.pipe';
import type { SesionUsuario } from '../../identidad/dominio/sesion';
import { RequiereAlgunPermiso, RequierePermiso, SesionActual } from '../../identidad/interfaz/decoradores';
import { AdministrarCotizaciones } from '../aplicacion/administrar-cotizaciones.caso-uso';
import { ConvertirCotizacion } from '../aplicacion/convertir-cotizacion.caso-uso';
import { ReporteConversionCotizaciones } from '../aplicacion/reporte-conversion.caso-uso';

/**
 * RF-13 · Cotizaciones («3. Cotizaciones y preventa» de la matriz RBAC). Con alcance PROPIO el
 * vendedor ve y opera solo las suyas; el caso de uso aplica el alcance y el estado.
 */
@Controller('ventas/cotizaciones')
export class CotizacionesController {
  constructor(
    private readonly cotizaciones: AdministrarCotizaciones,
    private readonly conversion: ConvertirCotizacion,
    private readonly reporte: ReporteConversionCotizaciones,
  ) {}

  @Get('opciones')
  @RequierePermiso('cotizaciones:leer')
  opciones(@SesionActual() s: SesionUsuario): Promise<OpcionesCotizacion> {
    return this.cotizaciones.opciones(s);
  }

  @Get('reporte-conversion')
  @RequierePermiso('cotizaciones:leer')
  reporteConversion(@Query(new ValidacionZod(FiltroReporteConversion)) f: FiltroReporteConversionValidado, @SesionActual() s: SesionUsuario): Promise<ReporteConversion> {
    return this.reporte.ejecutar(s, f);
  }

  @Get()
  @RequierePermiso('cotizaciones:leer')
  listar(@Query(new ValidacionZod(FiltroCotizaciones)) f: FiltroCotizacionesValidado, @SesionActual() s: SesionUsuario): Promise<ListaCotizaciones> {
    return this.cotizaciones.listar(s, f);
  }

  @Post()
  @RequierePermiso('cotizaciones:crear')
  async crear(@Body(new ValidacionZod(DatosCotizacion)) d: DatosCotizacionValidados, @SesionActual() s: SesionUsuario, @Req() req: FastifyRequest): Promise<CotizacionCreada> {
    return desenvolver(await this.cotizaciones.crear(s, d, req.ip));
  }

  @Get(':id')
  @RequierePermiso('cotizaciones:leer')
  async detalle(@Param('id', new ParseUUIDPipe()) id: string, @SesionActual() s: SesionUsuario): Promise<CotizacionDetalle> {
    return desenvolver(await this.cotizaciones.detalle(s, id));
  }

  @Put(':id')
  @RequierePermiso('cotizaciones:editar')
  @HttpCode(204)
  async editar(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(DatosCotizacion)) d: DatosCotizacionValidados,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    desenvolver(await this.cotizaciones.editar(s, id, d, req.ip));
  }

  @Post(':id/emision')
  @RequierePermiso('cotizaciones:editar')
  @HttpCode(200)
  async emitir(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(EmisionCotizacion)) d: EmisionCotizacionValidada,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<CotizacionEmitida> {
    return desenvolver(await this.cotizaciones.emitir(s, id, d, req.ip));
  }

  @Post(':id/anulacion')
  @RequiereAlgunPermiso('cotizaciones:editar', 'cotizaciones:anular')
  @HttpCode(204)
  async anular(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(AnulacionCotizacion)) d: AnulacionCotizacion,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    desenvolver(await this.cotizaciones.anular(s, id, d.motivo, req.ip));
  }

  @Post(':id/envios')
  @RequierePermiso('cotizaciones:editar')
  @HttpCode(204)
  async enviar(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(EnvioCotizacion)) d: EnvioCotizacionValidado,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    desenvolver(await this.cotizaciones.enviar(s, id, d, req.ip));
  }

  @Post(':id/duplicado')
  @RequierePermiso('cotizaciones:crear')
  async duplicar(@Param('id', new ParseUUIDPipe()) id: string, @SesionActual() s: SesionUsuario, @Req() req: FastifyRequest): Promise<CotizacionCreada> {
    return desenvolver(await this.cotizaciones.duplicar(s, id, req.ip));
  }

  @Get(':id/conversion')
  @RequierePermiso('cotizaciones:editar')
  async vistaConversion(@Param('id', new ParseUUIDPipe()) id: string, @SesionActual() s: SesionUsuario): Promise<VistaConversion> {
    return desenvolver(await this.conversion.vista(s, id));
  }

  @Post(':id/conversion')
  @RequierePermiso('cotizaciones:editar')
  async convertir(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(ConversionCotizacion)) d: ConversionCotizacionValidada,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<PreventaCreada> {
    return desenvolver(await this.conversion.convertir(s, id, d, req.ip));
  }
}