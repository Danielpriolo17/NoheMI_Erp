import { Body, Controller, Get, HttpCode, Post, Query, Req, Res } from '@nestjs/common';
import {
  type AprobacionEmitida, ConfirmacionTotp, type EstadoTotp, FiltroAprobaciones, InicioInscripcionTotp, type InscripcionTotpPendiente,
  type ListaAprobaciones, SolicitudAutorizacion, type SolicitudAutorizacionValidada,
} from '@nohemi/contracts';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { desenvolver } from '../../../comun/errores/excepcion-dominio';
import { ValidacionZod } from '../../../comun/http/validacion-zod.pipe';
import type { SesionUsuario } from '../../identidad/dominio/sesion';
import { RequierePermiso, SesionActual } from '../../identidad/interfaz/decoradores';
import { ConsultarAprobaciones } from '../aplicacion/consultar-aprobaciones';
import { EmitirAprobacion } from '../aplicacion/emitir-aprobacion.caso-uso';
import { InscribirTotp } from '../aplicacion/inscribir-totp.caso-uso';

/** RF-01 · Autorizaciones de supervisor "en caliente" e inscripción del PIN dinámico. */
@Controller()
export class AutorizacionController {
  constructor(
    private readonly emitirAprobacion: EmitirAprobacion,
    private readonly inscribirTotp: InscribirTotp,
    private readonly consultar: ConsultarAprobaciones,
  ) {}

  /** El supervisor se identifica en la terminal del solicitante; la sesión del cajero sigue abierta. */
  @Post('autorizaciones')
  @HttpCode(201)
  async autorizar(
    @Body(new ValidacionZod(SolicitudAutorizacion)) cuerpo: SolicitudAutorizacionValidada,
    @SesionActual() sesion: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<AprobacionEmitida> {
    return desenvolver(await this.emitirAprobacion.ejecutar(sesion, cuerpo, req.ip));
  }

  @Get('autorizaciones')
  @RequierePermiso('auditoria:leer')
  listar(@Query(new ValidacionZod(FiltroAprobaciones)) filtro: z.output<typeof FiltroAprobaciones>): Promise<ListaAprobaciones> {
    return this.consultar.recientes(filtro.limite);
  }

  @Get('auth/totp')
  estado(@SesionActual() sesion: SesionUsuario): Promise<EstadoTotp> {
    return this.inscribirTotp.consultar(sesion);
  }

  @Post('auth/totp/inscripcion')
  @HttpCode(200)
  async iniciarInscripcion(
    @Body(new ValidacionZod(InicioInscripcionTotp)) cuerpo: InicioInscripcionTotp,
    @SesionActual() sesion: SesionUsuario,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) res: FastifyReply,
  ): Promise<InscripcionTotpPendiente> {
    void res.header('Cache-Control', 'no-store');
    return desenvolver(await this.inscribirTotp.iniciar(sesion, cuerpo.clave, req.ip));
  }

  @Post('auth/totp/confirmar')
  @HttpCode(204)
  async confirmarInscripcion(
    @Body(new ValidacionZod(ConfirmacionTotp)) cuerpo: ConfirmacionTotp,
    @SesionActual() sesion: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    desenvolver(await this.inscribirTotp.confirmar(sesion, cuerpo.codigo, req.ip));
  }
}