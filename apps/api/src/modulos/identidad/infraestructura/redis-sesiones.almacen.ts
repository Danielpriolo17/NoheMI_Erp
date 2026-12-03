import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type Redis from 'ioredis';
import { RELOJ, type Reloj } from '../../../comun/tiempo/reloj';
import { REDIS } from '../../../infra/redis/redis.module';
import type { SesionUsuario } from '../dominio/sesion';
import type { AlmacenSesiones, DatosSesion } from '../aplicacion/puertos';

const claveSesion = (id: string) => `nh:sesion:${id}`;
const claveIndice = (usuarioId: string) => `nh:usuario:${usuarioId}:sesiones`;
export const huellaToken = (token: string): string => createHash('sha256').update(token).digest('hex');

/**
 * Sesiones del lado del servidor en Redis (RNF-03):
 *  · token opaco de 256 bits en cookie httpOnly; en Redis solo se guarda su SHA-256;
 *  · TTL = inactividad de la terminal (3–5 min en POS), renovado en cada petición;
 *  · caducidad absoluta independiente de la actividad;
 *  · índice por usuario para revocar todas sus sesiones (bloqueo, cambio de rol).
 */
@Injectable()
export class RedisAlmacenSesiones implements AlmacenSesiones {
  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  async crear(datos: DatosSesion): Promise<{ token: string; sesion: SesionUsuario }> {
    const token = randomBytes(32).toString('base64url');
    const sesion: SesionUsuario = { ...datos, sesionId: huellaToken(token) };
    await this.redis
      .multi()
      .set(claveSesion(sesion.sesionId), JSON.stringify(sesion), 'EX', sesion.inactividadSegundos)
      .sadd(claveIndice(sesion.usuarioId), sesion.sesionId)
      .expire(claveIndice(sesion.usuarioId), 86_400)
      .exec();
    return { token, sesion };
  }

  async obtenerYRenovar(token: string): Promise<SesionUsuario | null> {
    const id = huellaToken(token);
    const crudo = await this.redis.get(claveSesion(id));
    if (!crudo) return null;
    const sesion = JSON.parse(crudo) as SesionUsuario;
    if (new Date(sesion.expiraAbsolutaEn) <= this.reloj.ahora()) {
      await this.eliminar(sesion);
      return null;
    }
    await this.redis.expire(claveSesion(id), sesion.inactividadSegundos);
    return sesion;
  }

  async revocar(token: string): Promise<void> {
    const crudo = await this.redis.get(claveSesion(huellaToken(token)));
    if (crudo) await this.eliminar(JSON.parse(crudo) as SesionUsuario);
  }

  async revocarTodasDelUsuario(usuarioId: string): Promise<number> {
    const ids = await this.redis.smembers(claveIndice(usuarioId));
    if (ids.length > 0) await this.redis.del(...ids.map(claveSesion));
    await this.redis.del(claveIndice(usuarioId));
    return ids.length;
  }

  private async eliminar(s: SesionUsuario): Promise<void> {
    await this.redis.multi().del(claveSesion(s.sesionId)).srem(claveIndice(s.usuarioId), s.sesionId).exec();
  }
}