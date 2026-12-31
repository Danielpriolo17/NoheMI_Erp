import { Inject, Injectable } from '@nestjs/common';
import type { AntiguedadCustodia, ConciliacionCustodia, EstadoCustodia, FiltroConciliacionValidado, NuevoValeValidado, ValeDetalle, ValeEmitido } from '@nohemi/contracts';
import { type AsyncResult, type DomainError, domainError, err, ok } from '@nohemi/domain-core';
import { RELOJ, type Reloj } from '../../../comun/tiempo/reloj';
import { ENTORNO, type Entorno } from '../../../config/entorno';
import { AUDITORIA, type RegistroAuditoria } from '../../auditoria/auditoria.puerto';
import { fechaLocal } from '../../fiscal/dominio/numeracion';
import type { SesionUsuario } from '../../identidad/dominio/sesion';
import { parametroDias, validarVale } from '../dominio/entregas';
import { ENTREGAS, type EntregasRepositorio } from './puertos';

/**
 * RF-15 · Material facturado en custodia: estado de cuenta por cliente y factura, vales de retiro
 * parcial numerados (persona autorizada, documento verificado y firma) que generan la orden de
 * alistamiento, alerta por antigüedad y conciliación físico = disponible + reservado + custodia.
 */
@Injectable()
export class AdministrarCustodia {
  constructor(
    @Inject(ENTREGAS) private readonly repo: EntregasRepositorio,
    @Inject(AUDITORIA) private readonly auditoria: RegistroAuditoria,
    @Inject(RELOJ) private readonly reloj: Reloj,
    @Inject(ENTORNO) private readonly entorno: Entorno,
  ) {}

  private hoy = () => fechaLocal(this.reloj.ahora(), this.entorno.ZONA_HORARIA);
  private alcance = (s: SesionUsuario) => ({ sucursales: s.sucursales.length ? s.sucursales : null });
  private async diasAlerta() {
    return parametroDias(await this.repo.diasAlerta(), 60);
  }

  async estado(s: SesionUsuario, clienteId: string): AsyncResult<EstadoCustodia, DomainError> {
    // Solo las facturas de las sedes donde opera la sesión
    const e = await this.repo.estadoCustodia(clienteId, this.hoy(), await this.diasAlerta(), this.alcance(s));
    return e ? ok(e) : err(domainError('NO_ENCONTRADO', 'El cliente no existe'));
  }

  async emitirVale(s: SesionUsuario, d: NuevoValeValidado, ip: string): AsyncResult<ValeEmitido, DomainError> {
    const f = await this.repo.facturaCustodia(d.facturaId);
    if (!f || (s.sucursales.length > 0 && !s.sucursales.includes(f.sucursalId))) return err(domainError('NO_ENCONTRADO', 'La factura no existe'));
    if (f.estado !== 'EMITIDA') return err(domainError('TRANSICION_INVALIDA', `La factura ${f.documento} está anulada`));
    const persona = await this.repo.persona(d.personaAutorizadaId);
    if (!persona || persona.clienteId !== f.clienteId) return err(domainError('VALIDACION', 'La persona no está autorizada por el cliente de la factura', { campo: 'personaAutorizadaId' }));
    if (!persona.activa) return err(domainError('VALIDACION', `${persona.nombre} ya no está autorizado para retirar`, { campo: 'personaAutorizadaId' }));
    const v = validarVale(d.lineas, f.pendientes);
    if (!v.ok) return v;
    const r = await this.repo.emitirVale({
      facturaId: f.id,
      bodegaId: v.value.bodegaId,
      personaId: persona.id,
      emitidoPorId: s.usuarioId,
      firmaTrazo: d.firma.tipo === 'DIGITAL' ? d.firma.trazo : null,
      firmaFisica: d.firma.tipo === 'FISICA',
      observaciones: d.observaciones,
      lineas: d.lineas.map((l) => ({ ...l, productoId: f.pendientes.get(l.facturaLineaId)?.productoId as string })),
    });
    if (!r.ok) return r;
    await this.auditoria.registrar({
      modulo: 'DESPACHOS',
      accion: 'EMITIR_VALE_RETIRO',
      entidad: 'vale_retiro',
      entidadId: r.value.id,
      documento: r.value.numero,
      usuarioId: s.usuarioId,
      terminalId: s.terminal?.id ?? null,
      ip,
      valorAnterior: null,
      valorNuevo: {
        factura: f.documento,
        persona: persona.nombre,
        firma: d.firma.tipo,
        lineas: d.lineas.map((l) => `${f.pendientes.get(l.facturaLineaId)?.sku}: ${l.cantidad}`),
        alistamiento: r.value.alistamiento.numero,
      },
    });
    return ok(r.value);
  }

  async vale(s: SesionUsuario, id: string): AsyncResult<ValeDetalle, DomainError> {
    const v = await this.repo.vale(id);
    if (!v || (s.sucursales.length > 0 && !s.sucursales.includes(v.sucursalId))) return err(domainError('NO_ENCONTRADO', 'El vale no existe'));
    const { sucursalId: _s, ...detalle } = v;
    return ok(detalle);
  }

  async antiguedad(s: SesionUsuario): Promise<AntiguedadCustodia> {
    return this.repo.antiguedad(this.alcance(s), this.hoy(), await this.diasAlerta());
  }

  conciliacion(s: SesionUsuario, f: FiltroConciliacionValidado): Promise<ConciliacionCustodia> {
    return this.repo.conciliacion(f, this.alcance(s));
  }
}