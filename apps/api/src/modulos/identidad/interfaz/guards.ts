import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { domainError } from '@nohemi/domain-core';
import type { FastifyRequest } from 'fastify';
import { ENTORNO, type Entorno } from '../../../config/entorno';
import { ExcepcionDominio } from '../../../comun/errores/excepcion-dominio';
import { type AlmacenSesiones, SESIONES } from '../aplicacion/puertos';
import { tienePermiso } from '../dominio/sesion';
import { nombreCookieSesion } from './cookie-sesion';
import { META_CLAVE_TEMPORAL, META_PERMISOS, META_PERMISOS_ALGUNO, META_PUBLICO } from './decoradores';

const METODOS_SEGUROS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * 1º · Protección CSRF: toda petición que modifica estado debe provenir de un origen
 * autorizado (además de la cookie SameSite=Strict).
 */
@Injectable()
export class OrigenGuard implements CanActivate {
  constructor(@Inject(ENTORNO) private readonly entorno: Entorno) {}

  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<FastifyRequest>();
    if (METODOS_SEGUROS.has(req.method)) return true;
    const origen = req.headers.origin;
    const permitido = origen ? this.entorno.ORIGENES_PERMITIDOS.includes(origen) : req.headers['sec-fetch-site'] === 'same-origin';
    if (!permitido) throw new ExcepcionDominio(domainError('ORIGEN_NO_PERMITIDO', 'Origen de la solicitud no autorizado'));
    return true;
  }
}

/**
 * 2º · Autenticación: resuelve la sesión desde la cookie y renueva su inactividad.
 * Con contraseña inicial pendiente de cambio solo se permiten las rutas @PermitirClaveTemporal.
 */
@Injectable()
export class SesionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(SESIONES) private readonly sesiones: AlmacenSesiones,
    @Inject(ENTORNO) private readonly entorno: Entorno,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>(META_PUBLICO, [ctx.getHandler(), ctx.getClass()])) return true;
    const req = ctx.switchToHttp().getRequest<FastifyRequest>();
    const token = req.cookies[nombreCookieSesion(this.entorno)];
    const sesion = token ? await this.sesiones.obtenerYRenovar(token) : null;
    if (!token || !sesion) throw new ExcepcionDominio(domainError('NO_AUTENTICADO', 'Sesión inexistente o expirada'));
    const permiteTemporal = this.reflector.getAllAndOverride<boolean>(META_CLAVE_TEMPORAL, [ctx.getHandler(), ctx.getClass()]);
    if (sesion.debeCambiarClave && !permiteTemporal) {
      throw new ExcepcionDominio(domainError('CAMBIO_CLAVE_REQUERIDO', 'Debe cambiar su contraseña inicial antes de continuar'));
    }
    req.sesion = sesion;
    req.tokenSesion = token;
    return true;
  }
}

/** 3º · Autorización RBAC: exige los permisos de @RequierePermiso y al menos uno de @RequiereAlgunPermiso. */
@Injectable()
export class PermisosGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const requeridos = this.reflector.getAllAndOverride<string[] | undefined>(META_PERMISOS, [ctx.getHandler(), ctx.getClass()]);
    const alguno = this.reflector.getAllAndOverride<string[] | undefined>(META_PERMISOS_ALGUNO, [ctx.getHandler(), ctx.getClass()]);
    if (!requeridos?.length && !alguno?.length) return true;
    const sesion = ctx.switchToHttp().getRequest<FastifyRequest>().sesion;
    const faltante = requeridos?.find((p) => !sesion || !tienePermiso(sesion, p));
    if (faltante) throw new ExcepcionDominio(domainError('PROHIBIDO', 'No tiene permiso para esta acción', { permiso: faltante }));
    if (alguno?.length && !alguno.some((p) => sesion && tienePermiso(sesion, p))) {
      throw new ExcepcionDominio(domainError('PROHIBIDO', 'No tiene permiso para esta acción', { permiso: alguno.join(' | ') }));
    }
    return true;
  }
}