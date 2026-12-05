import { Inject, Injectable } from '@nestjs/common';
import {
  type EstadoRegistro, type NuevaResolucionValidada, type NuevoConsecutivoValidado, TIPOS_DOCUMENTO, requiereResolucion,
} from '@nohemi/contracts';
import { type AsyncResult, type DomainError, domainError, err, ok } from '@nohemi/domain-core';
import { AUDITORIA, type RegistroAuditoria } from '../../auditoria/auditoria.puerto';
import type { SesionUsuario } from '../../identidad/dominio/sesion';
import { validarNuevaResolucion, validarNuevoConsecutivo } from '../dominio/numeracion';
import { CalendarioFiscal } from './calendario-fiscal';
import { type Alcance, type FiscalEscritura, UNIDAD_TRABAJO_FISCAL, type UnidadTrabajoFiscal } from './puertos';

/** Todas las altas de numeración se serializan: son pocas y deben ver un estado consistente. */
const BLOQUEO_NUMERACION = 'fiscal:numeracion';

/**
 * RF-03 · Administración de resoluciones DIAN y consecutivos. Los registros nunca se
 * borran (los protege la BD); solo se activan o inactivan.
 */
@Injectable()
export class AdministrarNumeracion {
  constructor(
    @Inject(UNIDAD_TRABAJO_FISCAL) private readonly uow: UnidadTrabajoFiscal,
    @Inject(AUDITORIA) private readonly auditoria: RegistroAuditoria,
    private readonly calendario: CalendarioFiscal,
  ) {}

  async registrarResolucion(sesion: SesionUsuario, d: NuevaResolucionValidada, ip: string): AsyncResult<{ id: string }, DomainError> {
    const r = await this.uow.ejecutar(BLOQUEO_NUMERACION, async (repo) => {
      const rango = { desde: d.numeroDesde, hasta: d.numeroHasta };
      const valida = validarNuevaResolucion({ ...rango, prefijo: d.prefijo, vigenteHasta: d.vigenteHasta }, this.calendario.hoy(), await repo.resolucionesConPrefijo(d.prefijo));
      if (!valida.ok) return valida;
      return ok(
        await repo.crearResolucion({
          ...rango,
          tipoDocumento: d.tipoDocumento,
          numeroResolucion: d.numeroResolucion,
          prefijo: d.prefijo,
          vigenteDesde: d.vigenteDesde,
          vigenteHasta: d.vigenteHasta,
          esContingencia: d.tipoDocumento === 'FACTURA_CONTINGENCIA',
        }),
      );
    });
    if (r.ok) await this.auditar(sesion, ip, 'CREAR', 'resolucion_fiscal', r.value.id, { ...d });
    return r;
  }

  async crearConsecutivo(sesion: SesionUsuario, d: NuevoConsecutivoValidado, ip: string): AsyncResult<{ id: string }, DomainError> {
    const r = await this.uow.ejecutar(BLOQUEO_NUMERACION, async (repo) => {
      const alcance = await this.resolverAlcance(repo, d);
      if (!alcance.ok) return alcance;

      const resolucion = requiereResolucion(d.tipoDocumento) && d.resolucionId ? await repo.buscarResolucion(d.resolucionId) : null;
      const prefijo = resolucion?.prefijo ?? d.prefijo ?? '';
      const rango = { desde: d.rangoDesde, hasta: d.rangoHasta };
      const valida = validarNuevoConsecutivo(
        { ...rango, tipoDocumento: d.tipoDocumento, prefijo },
        {
          resolucion,
          mismoPrefijo: await repo.rangosConPrefijo(prefijo),
          activosMismoAlcance: await repo.contarActivosMismoAlcance(d.tipoDocumento, alcance.value),
        },
        this.calendario.hoy(),
      );
      if (!valida.ok) return valida;
      return ok(
        await repo.crearConsecutivo({
          ...rango,
          tipoDocumento: d.tipoDocumento,
          prefijo,
          resolucionId: resolucion?.id ?? null,
          sucursalId: alcance.value.sucursalId,
          terminalId: alcance.value.terminalId,
          siguiente: d.siguiente ?? d.rangoDesde,
        }),
      );
    });
    if (r.ok) await this.auditar(sesion, ip, 'CREAR', 'consecutivo', r.value.id, { ...d });
    return r;
  }

  async cambiarEstadoResolucion(sesion: SesionUsuario, id: string, estado: EstadoRegistro, ip: string): AsyncResult<void, DomainError> {
    const existe = await this.uow.ejecutar(null, (repo) => repo.cambiarEstadoResolucion(id, estado));
    if (!existe) return err(domainError('NO_ENCONTRADO', 'La resolución no existe'));
    await this.auditar(sesion, ip, estado === 'ACTIVO' ? 'ACTIVAR' : 'INACTIVAR', 'resolucion_fiscal', id, { estado });
    return ok(undefined);
  }

  async cambiarEstadoConsecutivo(sesion: SesionUsuario, id: string, estado: EstadoRegistro, ip: string): AsyncResult<void, DomainError> {
    const r = await this.uow.ejecutar(BLOQUEO_NUMERACION, async (repo): AsyncResult<void, DomainError> => {
      const c = await repo.buscarConsecutivo(id);
      if (!c) return err(domainError('NO_ENCONTRADO', 'El consecutivo no existe'));
      if (estado === 'ACTIVO' && c.estado !== 'ACTIVO' && (await repo.contarActivosMismoAlcance(c.tipoDocumento, c.alcance, id)) > 0) {
        return err(domainError('DUPLICADO', `Ya hay otro consecutivo activo de ${TIPOS_DOCUMENTO[c.tipoDocumento].titulo} con ese alcance`));
      }
      await repo.cambiarEstadoConsecutivo(id, estado);
      return ok(undefined);
    });
    if (r.ok) await this.auditar(sesion, ip, estado === 'ACTIVO' ? 'ACTIVAR' : 'INACTIVAR', 'consecutivo', id, { estado });
    return r;
  }

  /** Terminal → su sucursal queda registrada también; la terminal y la sucursal deben estar activas. */
  private async resolverAlcance(repo: FiscalEscritura, d: NuevoConsecutivoValidado): AsyncResult<Alcance, DomainError> {
    if (d.alcance === 'TERMINAL') {
      const t = await repo.buscarTerminal(d.terminalId ?? '');
      if (!t) return err(domainError('NO_ENCONTRADO', 'La terminal no existe'));
      if (!t.activa) return err(domainError('VALIDACION', `La terminal ${t.codigo} está inactiva`));
      return ok({ tipo: 'TERMINAL', sucursalId: t.sucursalId, terminalId: t.id });
    }
    if (d.alcance === 'SUCURSAL') {
      const s = await repo.buscarSucursal(d.sucursalId ?? '');
      if (!s) return err(domainError('NO_ENCONTRADO', 'La sucursal no existe'));
      if (!s.activa) return err(domainError('VALIDACION', 'La sucursal está inactiva'));
      return ok({ tipo: 'SUCURSAL', sucursalId: s.id, terminalId: null });
    }
    return ok({ tipo: 'GLOBAL', sucursalId: null, terminalId: null });
  }

  private auditar(s: SesionUsuario, ip: string, accion: string, entidad: string, entidadId: string, valorNuevo: Record<string, unknown>): Promise<void> {
    return this.auditoria.registrar({ modulo: 'FISCAL', accion, entidad, entidadId, usuarioId: s.usuarioId, terminalId: s.terminal?.id ?? null, ip, valorNuevo });
  }
}