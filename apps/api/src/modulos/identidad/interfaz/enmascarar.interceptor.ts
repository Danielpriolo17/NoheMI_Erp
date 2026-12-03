import { type CallHandler, type ExecutionContext, Injectable, type NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { type Observable, map } from 'rxjs';
import { enmascarar } from '../../../comun/http/enmascarar';
import { tieneCapacidad } from '../dominio/sesion';
import { META_ENMASCARAR } from './decoradores';

/** Aplica @Enmascarar: retira campos sensibles si la sesión no tiene la capacidad. */
@Injectable()
export class EnmascararInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const mapa = this.reflector.get<Record<string, readonly string[]> | undefined>(META_ENMASCARAR, ctx.getHandler());
    if (!mapa) return next.handle();
    const sesion = ctx.switchToHttp().getRequest<FastifyRequest>().sesion;
    const ocultos = new Set(
      Object.entries(mapa)
        .filter(([capacidad]) => !sesion || !tieneCapacidad(sesion, capacidad))
        .flatMap(([, campos]) => campos),
    );
    return next.handle().pipe(map((cuerpo: unknown) => enmascarar(cuerpo, ocultos)));
  }
}