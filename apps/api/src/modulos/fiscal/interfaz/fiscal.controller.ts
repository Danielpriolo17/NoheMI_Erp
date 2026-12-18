import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Req } from '@nestjs/common';
import {
  CambioEstado, type ListaAlertasFiscales, type ListaConsecutivos, type ListaResoluciones, NuevaResolucion, type NuevaResolucionValidada,
  NuevoConsecutivo, type NuevoConsecutivoValidado,
} from '@nohemi/contracts';
import type { FastifyRequest } from 'fastify';
import { desenvolver } from '../../../comun/errores/excepcion-dominio';
import { ValidacionZod } from '../../../comun/http/validacion-zod.pipe';
import type { SesionUsuario } from '../../identidad/dominio/sesion';
import { RequierePermiso, SesionActual } from '../../identidad/interfaz/decoradores';
import { AdministrarNumeracion } from '../aplicacion/administrar-numeracion.caso-uso';
import { ConsultarFiscal } from '../aplicacion/consultar-fiscal';

/** RF-03 · Resoluciones DIAN, consecutivos y alertas preventivas. */
@Controller('fiscal')
export class FiscalController {
  constructor(
    private readonly administrar: AdministrarNumeracion,
    private readonly consultar: ConsultarFiscal,
  ) {}

  @Get('resoluciones')
  @RequierePermiso('fiscal:leer')
  resoluciones(): Promise<ListaResoluciones> {
    return this.consultar.resoluciones();
  }

  @Post('resoluciones')
  @RequierePermiso('fiscal:crear')
  async registrarResolucion(
    @Body(new ValidacionZod(NuevaResolucion)) cuerpo: NuevaResolucionValidada,
    @SesionActual() sesion: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<{ id: string }> {
    return desenvolver(await this.administrar.registrarResolucion(sesion, cuerpo, req.ip));
  }

  @Patch('resoluciones/:id/estado')
  @RequierePermiso('fiscal:editar')
  @HttpCode(204)
  async estadoResolucion(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(CambioEstado)) cuerpo: CambioEstado,
    @SesionActual() sesion: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    desenvolver(await this.administrar.cambiarEstadoResolucion(sesion, id, cuerpo.estado, req.ip));
  }

  @Get('consecutivos')
  @RequierePermiso('fiscal:leer')
  consecutivos(): Promise<ListaConsecutivos> {
    return this.consultar.consecutivos();
  }

  @Post('consecutivos')
  @RequierePermiso('fiscal:crear')
  async crearConsecutivo(
    @Body(new ValidacionZod(NuevoConsecutivo)) cuerpo: NuevoConsecutivoValidado,
    @SesionActual() sesion: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<{ id: string }> {
    return desenvolver(await this.administrar.crearConsecutivo(sesion, cuerpo, req.ip));
  }

  @Patch('consecutivos/:id/estado')
  @RequierePermiso('fiscal:editar')
  @HttpCode(204)
  async estadoConsecutivo(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(CambioEstado)) cuerpo: CambioEstado,
    @SesionActual() sesion: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    desenvolver(await this.administrar.cambiarEstadoConsecutivo(sesion, id, cuerpo.estado, req.ip));
  }

  @Get('alertas')
  @RequierePermiso('fiscal:leer')
  alertas(): Promise<ListaAlertasFiscales> {
    return this.consultar.alertas();
  }
}