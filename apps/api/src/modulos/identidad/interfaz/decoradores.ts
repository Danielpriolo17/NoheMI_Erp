import { SetMetadata, createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import type { SesionUsuario } from '../dominio/sesion';

export const META_PUBLICO = 'nh:publico';
export const META_PERMISOS = 'nh:permisos';
export const META_PERMISOS_ALGUNO = 'nh:permisos-alguno';
export const META_ENMASCARAR = 'nh:enmascarar';

/** Ruta accesible sin sesión (login, salud). */
export const Publico = () => SetMetadata(META_PUBLICO, true);

/** Exige TODOS los permisos indicados (`recurso:accion`). */
export const RequierePermiso = (...codigos: string[]) => SetMetadata(META_PERMISOS, codigos);
/** Exige AL MENOS UNO de los permisos indicados: la misma consulta sirve a varios roles. */
export const RequiereAlgunPermiso = (...codigos: string[]) => SetMetadata(META_PERMISOS_ALGUNO, codigos);
/**
 * Enmascaramiento por capacidad (`*` de la matriz RBAC): si la sesión no tiene la
 * capacidad, los campos listados se eliminan de la respuesta.
 *   @Enmascarar({ 'campo:ver_costos': ['cpp', 'costo_ultimo'] })
 */
export const Enmascarar = (mapa: Readonly<Record<string, readonly string[]>>) => SetMetadata(META_ENMASCARAR, mapa);

/** Inyecta la sesión autenticada en el controlador. */
export const SesionActual = createParamDecorator((_: unknown, ctx: ExecutionContext): SesionUsuario => {
  const req = ctx.switchToHttp().getRequest<FastifyRequest>();
  if (!req.sesion) throw new Error('SesionActual usado en una ruta pública');
  return req.sesion;
});

declare module 'fastify' {
  interface FastifyRequest {
    sesion?: SesionUsuario;
    tokenSesion?: string;
  }
}


export const META_CLAVE_TEMPORAL = 'nh:clave-temporal';

/** Ruta disponible aunque el usuario aún deba cambiar su contraseña inicial (sesión, logout, cambio de clave). */
export const PermitirClaveTemporal = () => SetMetadata(META_CLAVE_TEMPORAL, true);