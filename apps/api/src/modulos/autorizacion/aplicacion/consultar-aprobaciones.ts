import { Inject, Injectable } from '@nestjs/common';
import type { ListaAprobaciones } from '@nohemi/contracts';
import { RELOJ, type Reloj } from '../../../comun/tiempo/reloj';
import { APROBACIONES, type AprobacionRepositorio } from './puertos';

/** RF-01 salidas: registro inmutable de autorizaciones con solicitante y aprobador. */
@Injectable()
export class ConsultarAprobaciones {
  constructor(
    @Inject(APROBACIONES) private readonly aprobaciones: AprobacionRepositorio,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  async recientes(limite: number): Promise<ListaAprobaciones> {
    return { elementos: await this.aprobaciones.listarRecientes(limite, this.reloj.ahora()) };
  }
}