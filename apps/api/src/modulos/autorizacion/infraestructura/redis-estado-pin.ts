import { Inject, Injectable } from '@nestjs/common';
import type Redis from 'ioredis';
import { REDIS } from '../../../infra/redis/redis.module';
import { MAX_FALLOS_PIN, MINUTOS_BLOQUEO_PIN } from '../dominio/aprobacion';
import { PASO_SEGUNDOS, VENTANA_PASOS } from '../dominio/totp';
import type { EstadoPinAlmacen } from '../aplicacion/puertos';

const claveFallos = (id: string) => `nh:pin:${id}:fallos`;
const claveBloqueo = (id: string) => `nh:pin:${id}:bloqueo`;
const clavePaso = (id: string, paso: number) => `nh:pin:${id}:paso:${paso}`;
const claveInscripcion = (id: string) => `nh:pin:${id}:inscripcion`;

/** Estado volátil del PIN de supervisor en Redis (operaciones atómicas, con TTL). */
@Injectable()
export class RedisEstadoPin implements EstadoPinAlmacen {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async segundosBloqueo(usuarioId: string): Promise<number | null> {
    const ttl = await this.redis.ttl(claveBloqueo(usuarioId));
    return ttl > 0 ? ttl : null;
  }

  async registrarFallo(usuarioId: string): Promise<{ fallos: number; bloqueado: boolean }> {
    const segundos = MINUTOS_BLOQUEO_PIN * 60;
    const r = await this.redis.multi().incr(claveFallos(usuarioId)).expire(claveFallos(usuarioId), segundos).exec();
    const fallos = Number(r?.[0]?.[1] ?? 0);
    if (fallos < MAX_FALLOS_PIN) return { fallos, bloqueado: false };
    await this.redis.multi().set(claveBloqueo(usuarioId), '1', 'EX', segundos).del(claveFallos(usuarioId)).exec();
    return { fallos, bloqueado: true };
  }

  async limpiarFallos(usuarioId: string): Promise<void> {
    await this.redis.del(claveFallos(usuarioId));
  }

  async marcarPasoUsado(usuarioId: string, paso: number): Promise<boolean> {
    // Vive lo que dura la ventana de aceptación del código (±VENTANA_PASOS)
    const ttl = PASO_SEGUNDOS * (2 * VENTANA_PASOS + 2);
    return (await this.redis.set(clavePaso(usuarioId, paso), '1', 'EX', ttl, 'NX')) === 'OK';
  }

  async guardarInscripcion(usuarioId: string, secretoBase32: string, segundos: number): Promise<void> {
    await this.redis.set(claveInscripcion(usuarioId), secretoBase32, 'EX', segundos);
  }

  obtenerInscripcion(usuarioId: string): Promise<string | null> {
    return this.redis.get(claveInscripcion(usuarioId));
  }

  async eliminarInscripcion(usuarioId: string): Promise<void> {
    await this.redis.del(claveInscripcion(usuarioId));
  }
}