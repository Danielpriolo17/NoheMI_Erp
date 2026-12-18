import { Body, Controller, Get, HttpCode, Post, Req, Res, Inject } from '@nestjs/common';
import { CambioClaveSolicitud, LoginSolicitud, type SesionRespuesta } from '@nohemi/contracts';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ENTORNO, type Entorno } from '../../../config/entorno';
import { desenvolver } from '../../../comun/errores/excepcion-dominio';
import { ValidacionZod } from '../../../comun/http/validacion-zod.pipe';
import { CambiarClave } from '../aplicacion/cambiar-clave.caso-uso';
import { CerrarSesion } from '../aplicacion/cerrar-sesion.caso-uso';
import { IniciarSesion } from '../aplicacion/iniciar-sesion.caso-uso';
import { type SesionUsuario, vistaPublica } from '../dominio/sesion';
import { nombreCookieSesion, opcionesCookieSesion } from './cookie-sesion';
import { PermitirClaveTemporal, Publico, SesionActual } from './decoradores';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly iniciarSesion: IniciarSesion,
    private readonly cerrarSesion: CerrarSesion,
    private readonly cambiarClave: CambiarClave,
    @Inject(ENTORNO) private readonly entorno: Entorno,
  ) {}

  @Post('login')
  @Publico()
  @HttpCode(200)
  async login(
    @Body(new ValidacionZod(LoginSolicitud)) cuerpo: LoginSolicitud,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) res: FastifyReply,
  ): Promise<SesionRespuesta> {
    const { token, sesion } = desenvolver(await this.iniciarSesion.ejecutar({ ...cuerpo, ip: req.ip }));
    void res.setCookie(nombreCookieSesion(this.entorno), token, opcionesCookieSesion(this.entorno)).header('Cache-Control', 'no-store');
    return vistaPublica(sesion);
  }

  @Post('logout')
  @PermitirClaveTemporal()
  @HttpCode(204)
  async logout(@SesionActual() sesion: SesionUsuario, @Req() req: FastifyRequest, @Res({ passthrough: true }) res: FastifyReply): Promise<void> {
    await this.cerrarSesion.ejecutar(req.tokenSesion as string, sesion, req.ip);
    void res.clearCookie(nombreCookieSesion(this.entorno), opcionesCookieSesion(this.entorno));
  }

  @Get('sesion')
  @PermitirClaveTemporal()
  sesion(@SesionActual() sesion: SesionUsuario, @Res({ passthrough: true }) res: FastifyReply): SesionRespuesta {
    void res.header('Cache-Control', 'no-store');
    return vistaPublica(sesion);
  }

  /** Cambia la contraseña y cierra TODAS las sesiones del usuario: debe ingresar de nuevo. */
  @Post('cambiar-clave')
  @PermitirClaveTemporal()
  @HttpCode(204)
  async cambiar(
    @Body(new ValidacionZod(CambioClaveSolicitud)) cuerpo: CambioClaveSolicitud,
    @SesionActual() sesion: SesionUsuario,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) res: FastifyReply,
  ): Promise<void> {
    desenvolver(await this.cambiarClave.ejecutar(sesion, { actual: cuerpo.actual, nueva: cuerpo.nueva, ip: req.ip }));
    void res.clearCookie(nombreCookieSesion(this.entorno), opcionesCookieSesion(this.entorno));
  }
}