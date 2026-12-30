import { Inject, Injectable } from '@nestjs/common';
import type { DecisionConfirmacionValidada, PagoPorConfirmar } from '@nohemi/contracts';
import { type AsyncResult, type DomainError, domainError, err, ok } from '@nohemi/domain-core';
import { RELOJ, type Reloj } from '../../../comun/tiempo/reloj';
import { AUDITORIA, type RegistroAuditoria } from '../../auditoria/auditoria.puerto';
import type { SesionUsuario } from '../../identidad/dominio/sesion';
import { COBROS, type CobrosRepositorio } from './puertos-cobro';

/**
 * RF-18 · Tesorería confirma (o rechaza con motivo) las transferencias y los cheques recibidos en
 * caja al verlos en el banco. Quien recibió el pago no puede confirmarlo (la BD también lo impide).
 */
@Injectable()
export class ConfirmarPagos {
  constructor(
    @Inject(COBROS) private readonly repo: CobrosRepositorio,
    @Inject(AUDITORIA) private readonly auditoria: RegistroAuditoria,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  listar(s: SesionUsuario, estado: 'PENDIENTE' | 'TODAS'): Promise<PagoPorConfirmar[]> {
    return this.repo.confirmaciones(estado, s.sucursales.length ? s.sucursales : null);
  }

  async decidir(s: SesionUsuario, id: string, d: DecisionConfirmacionValidada, ip: string): AsyncResult<void, DomainError> {
    const p = await this.repo.pagoParaConfirmar(id);
    if (!p || (s.sucursales.length > 0 && !s.sucursales.includes(p.sucursalId))) return err(domainError('NO_ENCONTRADO', 'El pago no existe'));
    if (p.estado !== 'PENDIENTE') return err(domainError('TRANSICION_INVALIDA', 'Este pago ya fue confirmado o rechazado'));
    if (p.cajeroId === s.usuarioId) return err(domainError('SOD', 'Quien recibió el pago no puede confirmarlo'));
    const r = await this.repo.decidir(id, s.usuarioId, d, this.reloj.ahora());
    if (!r.ok) return r;
    await this.auditoria.registrar({
      modulo: 'CAJA',
      accion: d.decision === 'CONFIRMAR' ? 'CONFIRMAR_PAGO' : 'RECHAZAR_PAGO',
      entidad: 'pago',
      entidadId: id,
      documento: p.documento,
      usuarioId: s.usuarioId,
      terminalId: s.terminal?.id ?? null,
      ip,
      valorAnterior: { estado: 'PENDIENTE' },
      valorNuevo: { estado: d.decision === 'CONFIRMAR' ? 'CONFIRMADO' : 'RECHAZADO', banco: p.banco, referencia: p.referencia, valor: p.valor, motivo: d.motivo },
    });
    return ok(undefined);
  }
}