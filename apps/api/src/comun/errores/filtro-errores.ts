import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import type { ErrorRespuesta } from '@nohemi/contracts';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ESTADO_HTTP } from './estado-http';
import { traducirErrorBaseDatos } from './errores-base-datos';
import { ExcepcionDominio, ExcepcionValidacion } from './excepcion-dominio';

/** Respuesta de error uniforme (contrato `ErrorRespuesta`) para toda la API. */
@Catch()
export class FiltroErrores implements ExceptionFilter {
  private readonly log = new Logger('Errores');

  catch(excepcion: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<FastifyRequest>();
    const res = ctx.getResponse<FastifyReply>();
    const { estado, cuerpo } = this.construir(excepcion, String(req.id));
    if (estado >= 500) this.log.error(`[${req.id}] ${req.method} ${req.url}`, excepcion instanceof Error ? excepcion.stack : String(excepcion));
    void res.status(estado).header('Cache-Control', 'no-store').send(cuerpo);
  }

  construir(excepcion: unknown, solicitudId: string): { estado: number; cuerpo: ErrorRespuesta } {
    if (excepcion instanceof ExcepcionDominio) {
      const { codigo, mensaje, detalle } = excepcion.error;
      return { estado: ESTADO_HTTP[codigo], cuerpo: { codigo, mensaje, ...(detalle ? { detalle } : {}), solicitudId } };
    }
    if (excepcion instanceof ExcepcionValidacion) {
      return {
        estado: 400,
        cuerpo: { codigo: 'VALIDACION', mensaje: excepcion.message, campos: [...excepcion.campos], solicitudId },
      };
    }
    const bd = traducirErrorBaseDatos(excepcion);
    if (bd) {
      return {
        estado: ESTADO_HTTP[bd.codigo],
        cuerpo: { codigo: bd.codigo, mensaje: bd.mensaje, ...(bd.detalle ? { detalle: bd.detalle } : {}), solicitudId },
      };
    }
    if (excepcion instanceof HttpException) {
      const estado = excepcion.getStatus();
      return { estado, cuerpo: { codigo: `HTTP_${estado}`, mensaje: excepcion.message, solicitudId } };
    }
    return { estado: 500, cuerpo: { codigo: 'ERROR_INTERNO', mensaje: 'Error interno del servidor', solicitudId } };
  }
}