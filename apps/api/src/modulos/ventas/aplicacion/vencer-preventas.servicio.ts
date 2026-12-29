import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { RELOJ, type Reloj } from '../../../comun/tiempo/reloj';
import { PREVENTAS, type PreventasRepositorio } from './puertos-preventas';

/** Cada cuánto se revisan los tickets vencidos. */
const INTERVALO_MS = 60_000;

/**
 * RF-14a · Los tickets de preventa no cobrados dentro de su vigencia pasan a VENCIDA cada minuto.
 * Mientras tanto, la consulta y el cobro ya los tratan como vencidos por su hora de expiración.
 */
@Injectable()
export class VencerPreventas implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger(VencerPreventas.name);
  private temporizador: NodeJS.Timeout | null = null;
  private enCurso = false;

  constructor(
    @Inject(PREVENTAS) private readonly repo: PreventasRepositorio,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  onApplicationBootstrap(): void {
    this.temporizador = setInterval(() => void this.ejecutar(), INTERVALO_MS);
    this.temporizador.unref();
  }

  onModuleDestroy(): void {
    if (this.temporizador) clearInterval(this.temporizador);
  }

  async ejecutar(): Promise<number> {
    if (this.enCurso) return 0;
    this.enCurso = true;
    try {
      const n = await this.repo.vencer(this.reloj.ahora());
      if (n > 0) this.log.log(`${n} preventa(s) vencida(s)`);
      return n;
    } catch (e) {
      this.log.error(`No fue posible vencer las preventas: ${(e as Error).message}`);
      return 0;
    } finally {
      this.enCurso = false;
    }
  }
}