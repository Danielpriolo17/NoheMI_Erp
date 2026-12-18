import { Inject, Injectable } from '@nestjs/common';
import type { CodigoAccionSupervisada } from '@nohemi/contracts';
import { type AsyncResult, type DomainError, domainError, err, ok } from '@nohemi/domain-core';
import { RELOJ, type Reloj } from '../../../comun/tiempo/reloj';
import { hashContexto } from '../dominio/aprobacion';
import { APROBACIONES, type AprobacionRepositorio } from './puertos';

export interface SolicitudConsumo {
  readonly aprobacionId: string;
  readonly solicitanteId: string;
  readonly accion: CodigoAccionSupervisada;
  readonly recursoId?: string | null;
  /** Debe ser el MISMO contexto enviado al pedir la autorización. */
  readonly contexto: Readonly<Record<string, unknown>>;
}

/**
 * Puerto de entrada para los casos de uso que ejecutan acciones excepcionales
 * (anular factura, descuento extra, liberar cupo…). Consume la aprobación de forma
 * atómica: un solo uso, vigente, del mismo solicitante, acción, recurso y payload.
 */
@Injectable()
export class ConsumirAprobacion {
  constructor(
    @Inject(APROBACIONES) private readonly aprobaciones: AprobacionRepositorio,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  async ejecutar(s: SolicitudConsumo): AsyncResult<{ aprobadorId: string }, DomainError> {
    const r = await this.aprobaciones.consumir(
      {
        aprobacionId: s.aprobacionId,
        solicitanteId: s.solicitanteId,
        accion: s.accion,
        recursoId: s.recursoId ?? null,
        contextoHash: hashContexto(s.contexto),
      },
      this.reloj.ahora(),
    );
    return r
      ? ok(r)
      : err(domainError('APROBACION_INVALIDA', 'La autorización no existe, venció, ya fue usada o no corresponde a esta operación'));
  }
}