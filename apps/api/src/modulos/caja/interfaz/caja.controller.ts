import { Body, Controller, Get, Post, Req } from '@nestjs/common';
import { AperturaTurno, type AperturaTurnoValidada, type EstadoCaja, type TurnoCaja } from '@nohemi/contracts';
import type { FastifyRequest } from 'fastify';
import { desenvolver } from '../../../comun/errores/excepcion-dominio';
import { ValidacionZod } from '../../../comun/http/validacion-zod.pipe';
import type { SesionUsuario } from '../../identidad/dominio/sesion';
import { RequierePermiso, SesionActual } from '../../identidad/interfaz/decoradores';
import { AdministrarTurnos } from '../aplicacion/administrar-turnos.caso-uso';

/** RF-18 · Turno de caja de la terminal de la sesión. */
@Controller('caja')
export class CajaController {
  constructor(private readonly turnos: AdministrarTurnos) {}

  @Get('turno')
  @RequierePermiso('caja:leer')
  estado(@SesionActual() sesion: SesionUsuario): Promise<EstadoCaja> {
    return this.turnos.estado(sesion);
  }

  @Post('turno')
  @RequierePermiso('caja:crear')
  async abrir(
    @Body(new ValidacionZod(AperturaTurno)) cuerpo: AperturaTurnoValidada,
    @SesionActual() sesion: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<TurnoCaja> {
    return desenvolver(await this.turnos.abrir(sesion, cuerpo, req.ip));
  }
}