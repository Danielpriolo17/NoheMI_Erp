import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { crearPrismaClient, type PrismaClient } from '@nohemi/db';
import { ENTORNO, type Entorno } from '../../config/entorno';

/** Cliente Prisma compartido (rol `nohemi_app`). Solo lo usan los adaptadores de infraestructura. */
@Injectable()
export class PrismaService implements OnModuleDestroy {
  readonly cliente: PrismaClient;

  constructor(@Inject(ENTORNO) entorno: Entorno) {
    this.cliente = crearPrismaClient({ connectionString: entorno.DATABASE_URL });
  }

  async onModuleDestroy(): Promise<void> {
    await this.cliente.$disconnect();
  }
}