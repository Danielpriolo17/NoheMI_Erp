import { Inject, Injectable } from '@nestjs/common';
import { RELOJ, type Reloj } from '../../../comun/tiempo/reloj';
import { ENTORNO, type Entorno } from '../../../config/entorno';
import { fechaLocal } from '../dominio/numeracion';

/** "Hoy" fiscal: la fecha local en la zona horaria del negocio (ZONA_HORARIA), no la de UTC. */
@Injectable()
export class CalendarioFiscal {
  constructor(
    @Inject(RELOJ) private readonly reloj: Reloj,
    @Inject(ENTORNO) private readonly entorno: Entorno,
  ) {}

  hoy(): string {
    return fechaLocal(this.reloj.ahora(), this.entorno.ZONA_HORARIA);
  }
}