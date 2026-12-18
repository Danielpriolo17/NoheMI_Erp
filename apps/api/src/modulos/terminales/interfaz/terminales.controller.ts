import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Req } from '@nestjs/common';
import {
  EdicionTerminal, type EdicionTerminalValidada, type ListaSucursales, type ListaTerminales, NuevaTerminal, type NuevaTerminalValidada,
} from '@nohemi/contracts';
import type { FastifyRequest } from 'fastify';
import { desenvolver } from '../../../comun/errores/excepcion-dominio';
import { ValidacionZod } from '../../../comun/http/validacion-zod.pipe';
import type { SesionUsuario } from '../../identidad/dominio/sesion';
import { RequierePermiso, SesionActual } from '../../identidad/interfaz/decoradores';
import { AdministrarTerminales } from '../aplicacion/administrar-terminales.caso-uso';

/** RF-04 · Cajas, terminales POS y periféricos. */
@Controller()
export class TerminalesController {
  constructor(private readonly terminales: AdministrarTerminales) {}

  @Get('terminales')
  @RequierePermiso('seguridad:leer')
  listar(): Promise<ListaTerminales> {
    return this.terminales.listar();
  }

  @Post('terminales')
  @RequierePermiso('seguridad:crear')
  async crear(
    @Body(new ValidacionZod(NuevaTerminal)) cuerpo: NuevaTerminalValidada,
    @SesionActual() sesion: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<{ id: string }> {
    return desenvolver(await this.terminales.crear(sesion, cuerpo, req.ip));
  }

  @Put('terminales/:id')
  @RequierePermiso('seguridad:editar')
  @HttpCode(204)
  async editar(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(EdicionTerminal)) cuerpo: EdicionTerminalValidada,
    @SesionActual() sesion: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    desenvolver(await this.terminales.editar(sesion, id, cuerpo, req.ip));
  }

  /** Sucursales activas con sus bodegas físicas (para los formularios de terminales y consecutivos). */
  @Get('sucursales')
  @RequierePermiso('seguridad:leer')
  sucursales(): Promise<ListaSucursales> {
    return this.terminales.sucursales();
  }
}