import { Inject, Injectable } from '@nestjs/common';
import type { EventoCarritoEntrada, FacturaDetalle, VentasTurno } from '@nohemi/contracts';
import { type AsyncResult, type DomainError, domainError, err, ok } from '@nohemi/domain-core';
import { type SesionUsuario, tienePermiso } from '../../identidad/dominio/sesion';
import { COBROS, type CobrosRepositorio } from './puertos-cobro';

const NO_EXISTE = domainError('NO_ENCONTRADO', 'La factura no existe');

/**
 * Facturas de la caja: la tirilla de una venta, las ventas del turno vigente y el registro de lo
 * que se retira del carrito antes de cobrar (CB-07).
 */
@Injectable()
export class ConsultarVentas {
  constructor(@Inject(COBROS) private readonly repo: CobrosRepositorio) {}

  /** La ve quien la cobró o la vendió; con alcance de sede o global, cualquiera de sus sedes. */
  async detalle(s: SesionUsuario, id: string): AsyncResult<FacturaDetalle, DomainError> {
    const f = await this.repo.detalle(id);
    if (!f) return err(NO_EXISTE);
    const sede = s.sucursales.length === 0 || s.sucursales.includes(f.sucursalId);
    const propia = f.cajeroId === s.usuarioId || f.vendedorId === s.usuarioId;
    const amplia = tienePermiso(s, 'facturacion:leer') && s.permisos['facturacion:leer'] !== 'PROPIO';
    if (!sede || !(propia || amplia)) return err(NO_EXISTE);
    const { sucursalId: _s, cajeroId: _c, vendedorId: _v, ...detalle } = f;
    return ok(detalle);
  }

  async ventasTurno(s: SesionUsuario): Promise<VentasTurno> {
    const caja = s.terminal ? await this.repo.contexto(s.terminal.id, s.usuarioId) : null;
    if (!caja) return { turnoId: null, facturas: [], porMedio: [], total: '0.00' };
    return this.repo.ventasTurno(caja.turnoId);
  }

  async eventoCarrito(s: SesionUsuario, e: EventoCarritoEntrada): AsyncResult<void, DomainError> {
    if (!s.terminal) return err(domainError('VALIDACION', 'El carrito pertenece a una terminal POS'));
    const caja = await this.repo.contexto(s.terminal.id, s.usuarioId);
    const r = await this.repo.eventoCarrito({ ...e, terminalId: s.terminal.id, usuarioId: s.usuarioId, turnoId: caja?.turnoId ?? null });
    return r.ok ? ok(undefined) : r;
  }
}