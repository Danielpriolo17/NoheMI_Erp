import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import {
  type AlistamientoFinalizado, type AntiguedadCustodia, type ComprobanteSalida, type ConciliacionCustodia, ConsultaPorteria, type EstadoCustodia, FiltroAlistamiento,
  type FiltroAlistamientoValidado, FiltroConciliacion, type FiltroConciliacionValidado, FinalizacionAlistamiento, type FinalizacionAlistamientoValidada, type ListaAlistamiento,
  NuevoVale, type NuevoValeValidado, type OrdenAlistamientoDetalle, type SalidaAutorizada, type ValeDetalle, type ValeEmitido, type VistaPorteria,
} from '@nohemi/contracts';
import type { FastifyRequest } from 'fastify';
import { desenvolver } from '../../../comun/errores/excepcion-dominio';
import { ValidacionZod } from '../../../comun/http/validacion-zod.pipe';
import type { SesionUsuario } from '../../identidad/dominio/sesion';
import { RequiereAlgunPermiso, RequierePermiso, SesionActual } from '../../identidad/interfaz/decoradores';
import { AdministrarAlistamiento, PERMISOS_BODEGA } from '../aplicacion/administrar-alistamiento.caso-uso';
import { AdministrarCustodia } from '../aplicacion/administrar-custodia.caso-uso';
import { ValidarPorteria } from '../aplicacion/validar-porteria.caso-uso';

/** RF-15 · Alistamiento en bodega, salida por portería (CB-07) y material en custodia. */
@Controller('entregas')
export class EntregasController {
  constructor(
    private readonly alistamiento: AdministrarAlistamiento,
    private readonly porteria: ValidarPorteria,
    private readonly custodia: AdministrarCustodia,
  ) {}

  @Get('alistamiento')
  @RequierePermiso('despachos:leer')
  listar(@Query(new ValidacionZod(FiltroAlistamiento)) f: FiltroAlistamientoValidado, @SesionActual() s: SesionUsuario): Promise<ListaAlistamiento> {
    return this.alistamiento.listar(s, f);
  }

  @Get('alistamiento/:id')
  @RequierePermiso('despachos:leer')
  async detalle(@Param('id', new ParseUUIDPipe()) id: string, @SesionActual() s: SesionUsuario): Promise<OrdenAlistamientoDetalle> {
    return desenvolver(await this.alistamiento.detalle(s, id));
  }

  @Post('alistamiento/:id/tomar')
  @RequierePermiso('despachos:editar')
  @RequiereAlgunPermiso(...PERMISOS_BODEGA)
  @HttpCode(204)
  async tomar(@Param('id', new ParseUUIDPipe()) id: string, @SesionActual() s: SesionUsuario, @Req() req: FastifyRequest): Promise<void> {
    desenvolver(await this.alistamiento.tomar(s, id, req.ip));
  }

  @Post('alistamiento/:id/finalizar')
  @RequierePermiso('despachos:editar')
  @RequiereAlgunPermiso(...PERMISOS_BODEGA)
  @HttpCode(200)
  async finalizar(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(FinalizacionAlistamiento)) d: FinalizacionAlistamientoValidada,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<AlistamientoFinalizado> {
    return desenvolver(await this.alistamiento.finalizar(s, id, d, req.ip));
  }

  @Get('salidas/:id/comprobante')
  @RequierePermiso('despachos:leer')
  async comprobante(@Param('id', new ParseUUIDPipe()) id: string, @SesionActual() s: SesionUsuario): Promise<ComprobanteSalida> {
    return desenvolver(await this.porteria.comprobante(s, id));
  }

  @Post('porteria/consulta')
  @RequierePermiso('porteria:validar_salida')
  @HttpCode(200)
  async consultar(@Body(new ValidacionZod(ConsultaPorteria)) d: ConsultaPorteria, @SesionActual() s: SesionUsuario, @Req() req: FastifyRequest): Promise<VistaPorteria> {
    return desenvolver(await this.porteria.consultar(s, d.codigo, req.ip));
  }

  @Post('porteria/salida')
  @RequierePermiso('porteria:validar_salida')
  @HttpCode(200)
  async autorizar(@Body(new ValidacionZod(ConsultaPorteria)) d: ConsultaPorteria, @SesionActual() s: SesionUsuario, @Req() req: FastifyRequest): Promise<SalidaAutorizada> {
    return desenvolver(await this.porteria.autorizar(s, d.codigo, req.ip));
  }

  @Get('custodia/clientes/:id')
  @RequiereAlgunPermiso('despachos:leer', 'facturacion:leer')
  async estado(@Param('id', new ParseUUIDPipe()) id: string, @SesionActual() s: SesionUsuario): Promise<EstadoCustodia> {
    return desenvolver(await this.custodia.estado(s, id));
  }

  @Get('custodia/antiguedad')
  @RequiereAlgunPermiso('despachos:leer', 'facturacion:leer')
  antiguedad(@SesionActual() s: SesionUsuario): Promise<AntiguedadCustodia> {
    return this.custodia.antiguedad(s);
  }

  @Get('custodia/conciliacion')
  @RequiereAlgunPermiso('despachos:leer', 'inventario:leer')
  conciliacion(@Query(new ValidacionZod(FiltroConciliacion)) f: FiltroConciliacionValidado, @SesionActual() s: SesionUsuario): Promise<ConciliacionCustodia> {
    return this.custodia.conciliacion(s, f);
  }

  @Post('vales')
  @RequiereAlgunPermiso('despachos:crear', 'facturacion:crear')
  async emitirVale(@Body(new ValidacionZod(NuevoVale)) d: NuevoValeValidado, @SesionActual() s: SesionUsuario, @Req() req: FastifyRequest): Promise<ValeEmitido> {
    return desenvolver(await this.custodia.emitirVale(s, d, req.ip));
  }

  @Get('vales/:id')
  @RequiereAlgunPermiso('despachos:leer', 'facturacion:leer')
  async vale(@Param('id', new ParseUUIDPipe()) id: string, @SesionActual() s: SesionUsuario): Promise<ValeDetalle> {
    return desenvolver(await this.custodia.vale(s, id));
  }
}