import { Controller, Get, Inject, Res } from '@nestjs/common';
import type { SaludRespuesta } from '@nohemi/contracts';
import type { FastifyReply } from 'fastify';
import type Redis from 'ioredis';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { REDIS } from '../../infra/redis/redis.module';
import { Publico } from '../identidad/interfaz/decoradores';

async function medir(fn: () => Promise<unknown>): Promise<number | null> {
  const inicio = performance.now();
  try {
    await fn();
    return Math.round((performance.now() - inicio) * 10) / 10;
  } catch {
    return null;
  }
}

@Controller('salud')
export class SaludController {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  /** Sonda de la barra de estado y del balanceador: 503 si una dependencia no responde. */
  @Get()
  @Publico()
  async salud(@Res({ passthrough: true }) res: FastifyReply): Promise<SaludRespuesta> {
    const [baseDatosMs, redisMs] = await Promise.all([
      medir(() => this.prisma.cliente.$queryRaw`SELECT 1`),
      medir(() => this.redis.ping()),
    ]);
    const estado = baseDatosMs !== null && redisMs !== null ? 'ok' : 'degradado';
    void res.status(estado === 'ok' ? 200 : 503).header('Cache-Control', 'no-store');
    return { estado, servicio: 'nohemi-api', baseDatosMs, redisMs, instante: new Date().toISOString() };
  }
}