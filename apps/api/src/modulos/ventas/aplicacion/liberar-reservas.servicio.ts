import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { RELOJ, type Reloj } from '../../../comun/tiempo/reloj';
import { COTIZACIONES, type CotizacionesRepositorio } from './puertos-cotizaciones';

/** Cada cuánto se revisan las reservas vencidas. */
const INTERVALO_MS = 60_000;

/**
 * RF-13 · La reserva temporal de una cotización vence sola: cada minuto, las reservas cuyo plazo
 * pasó devuelven su inventario al disponible. Con varias instancias de la API, solo una trabaja a
 * la vez (bloqueo consultivo en la base de datos).
 */
@Injectable()
export class LiberarReservasVencidas implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly log = new Logger(LiberarReservasVencidas.name);
  private temporizador: NodeJS.Timeout | null = null;
  private enCurso = false;

  constructor(
    @Inject(COTIZACIONES) private readonly repo: CotizacionesRepositorio,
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
      const n = await this.repo.liberarReservasVencidas(this.reloj.ahora());
      if (n > 0) this.log.log(`Reservas vencidas liberadas en ${n} cotización(es)`);
      return n;
    } catch (e) {
      this.log.error(`No fue posible liberar las reservas vencidas: ${(e as Error).message}`);
      return 0;
    } finally {
      this.enCurso = false;
    }
  }
}