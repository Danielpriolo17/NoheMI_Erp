import { Inject, Injectable } from '@nestjs/common';
import type { ValidacionCredito } from '@nohemi/contracts';
import { type AsyncResult, type DomainError, dinero, dec, domainError, err, ok } from '@nohemi/domain-core';
import { RELOJ, type Reloj } from '../../../comun/tiempo/reloj';
import { ENTORNO, type Entorno } from '../../../config/entorno';
import { fechaLocal } from '../../fiscal/dominio/numeracion';
import { evaluarCredito, validarPedidoCredito } from '../dominio/clientes';
import { CLIENTES, type ClientesRepositorio } from './puertos';

/**
 * RF-12 · Validación en tiempo real del cupo: el pedido no puede exceder el cupo disponible ni
 * el cliente presentar facturas vencidas más allá de sus días de gracia. La usarán la preventa,
 * el POS y las cotizaciones a crédito.
 */
@Injectable()
export class ConsultarCredito {
  constructor(
    @Inject(CLIENTES) private readonly repo: ClientesRepositorio,
    @Inject(RELOJ) private readonly reloj: Reloj,
    @Inject(ENTORNO) private readonly entorno: Entorno,
  ) {}

  async ejecutar(clienteId: string, monto?: string): AsyncResult<ValidacionCredito, DomainError> {
    const ref = await this.repo.referencia(clienteId);
    if (!ref) return err(domainError('NO_ENCONTRADO', 'El cliente no existe'));
    const cartera = await this.repo.cartera(clienteId, fechaLocal(this.reloj.ahora(), this.entorno.ZONA_HORARIA));
    const credito = evaluarCredito({
      activo: ref.activo,
      cupo: ref.cupo,
      plazoDias: ref.plazoDias,
      diasGracia: ref.diasGracia,
      bloqueoManual: ref.bloqueoMotivo,
      utilizado: cartera.utilizado,
      vencido: cartera.vencido,
    });
    if (monto === undefined) return ok({ credito, monto: null, aprobado: credito.puedeVenderCredito, motivo: credito.motivo });
    const r = validarPedidoCredito(credito, monto);
    return ok({ credito, monto: dinero(dec(monto)).toFixed(2), ...r });
  }
}