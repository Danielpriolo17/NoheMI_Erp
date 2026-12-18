import { Inject, Injectable } from '@nestjs/common';
import {
  ACCIONES_SUPERVISADAS, type AprobacionEmitida, type SolicitudAutorizacionValidada, VIGENCIA_APROBACION_SEGUNDOS,
} from '@nohemi/contracts';
import { type AsyncResult, type DomainError, domainError, err, ok, pipeAsync } from '@nohemi/domain-core';
import { RELOJ, type Reloj } from '../../../comun/tiempo/reloj';
import { AUDITORIA, type RegistroAuditoria } from '../../auditoria/auditoria.puerto';
import { HASHER, type Hasher } from '../../identidad/aplicacion/puertos';
import type { SesionUsuario } from '../../identidad/dominio/sesion';
import { evaluarFacultad, hashContexto } from '../dominio/aprobacion';
import { APROBACIONES, type AprobacionRepositorio, SUPERVISORES, type Supervisor, type SupervisorRepositorio } from './puertos';
import { VerificadorSupervisor } from './verificador-supervisor';

const RECHAZO_GENERICO = (): DomainError => domainError('AUTORIZACION_RECHAZADA', 'Supervisor o código incorrectos');

/**
 * RF-01 · Autorización "en caliente": el supervisor se identifica en la terminal del cajero
 * SIN cerrar su sesión. Resultado: una aprobación de un solo uso, atada a la acción, al
 * recurso y al hash del payload, válida VIGENCIA_APROBACION_SEGUNDOS.
 *   buscar supervisor → verificar PIN/clave → facultad y SoD → emitir y auditar
 */
@Injectable()
export class EmitirAprobacion {
  constructor(
    @Inject(SUPERVISORES) private readonly supervisores: SupervisorRepositorio,
    @Inject(APROBACIONES) private readonly aprobaciones: AprobacionRepositorio,
    @Inject(HASHER) private readonly hasher: Hasher,
    @Inject(AUDITORIA) private readonly auditoria: RegistroAuditoria,
    @Inject(RELOJ) private readonly reloj: Reloj,
    private readonly verificador: VerificadorSupervisor,
  ) {}

  ejecutar(sesion: SesionUsuario, sol: SolicitudAutorizacionValidada, ip: string): AsyncResult<AprobacionEmitida, DomainError> {
    return pipeAsync(
      this.buscar(sesion, sol, ip),
      (s: Supervisor) => this.verificar(s, sesion, sol, ip),
      (s: Supervisor) => this.evaluar(s, sesion, sol, ip),
      (s: Supervisor) => this.emitir(s, sesion, sol, ip),
    );
  }

  private async buscar(sesion: SesionUsuario, sol: SolicitudAutorizacionValidada, ip: string): AsyncResult<Supervisor, DomainError> {
    const s = await this.supervisores.buscarPorUsername(sol.supervisor);
    if (s?.activo) return ok(s);
    // Mismo costo de respuesta exista o no el usuario (anti-enumeración)
    if (sol.metodo === 'CLAVE') await this.hasher.simularVerificacion(sol.credencial);
    await this.auditar(sesion, ip, 'APROBACION_RECHAZADA', null, { accion: sol.accion, motivo: 'supervisor_inexistente', supervisor: sol.supervisor });
    return err(RECHAZO_GENERICO());
  }

  private async verificar(s: Supervisor, sesion: SesionUsuario, sol: SolicitudAutorizacionValidada, ip: string): AsyncResult<Supervisor, DomainError> {
    const r = await this.verificador.verificar(s, sol.metodo, sol.credencial);
    if (r.ok) return ok(s);
    await this.auditar(sesion, ip, 'APROBACION_RECHAZADA', null, {
      accion: sol.accion,
      motivo: r.error.tipo === 'bloqueado' ? 'pin_bloqueado' : 'credencial_invalida',
      supervisor: s.username,
      metodo: sol.metodo,
    });
    if (r.error.tipo === 'credencial' && r.error.bloqueadoAhora) {
      await this.auditar(sesion, ip, 'PIN_BLOQUEADO', null, { supervisor: s.username }, { tipo: 'usuario', id: s.id });
    }
    return err(r.error.error);
  }

  private async evaluar(s: Supervisor, sesion: SesionUsuario, sol: SolicitudAutorizacionValidada, ip: string): AsyncResult<Supervisor, DomainError> {
    const r = evaluarFacultad(s, sesion.usuarioId, sol.accion);
    if (r.ok) return ok(s);
    await this.auditar(sesion, ip, 'APROBACION_RECHAZADA', null, { accion: sol.accion, motivo: r.error.codigo, supervisor: s.username });
    return r;
  }

  private async emitir(s: Supervisor, sesion: SesionUsuario, sol: SolicitudAutorizacionValidada, ip: string): AsyncResult<AprobacionEmitida, DomainError> {
    const ahora = this.reloj.ahora();
    const expiraEn = new Date(ahora.getTime() + VIGENCIA_APROBACION_SEGUNDOS * 1000);
    const { id } = await this.aprobaciones.emitir({
      accion: sol.accion,
      recursoTipo: sol.recursoTipo ?? null,
      recursoId: sol.recursoId ?? null,
      contextoHash: hashContexto(sol.contexto),
      motivo: sol.motivo,
      solicitanteId: sesion.usuarioId,
      aprobadorId: s.id,
      terminalId: sesion.terminal?.id ?? null,
      emitidaEn: ahora,
      expiraEn,
    });
    await this.auditar(
      sesion,
      ip,
      'APROBACION_PIN',
      id,
      {
        accion: sol.accion,
        titulo: ACCIONES_SUPERVISADAS[sol.accion].titulo,
        recurso: sol.recursoId ? `${sol.recursoTipo ?? ''}:${sol.recursoId}` : null,
        motivo: sol.motivo,
        metodo: sol.metodo,
        solicitante: sesion.username,
        aprobador: s.username,
      },
      { tipo: 'aprobacion_supervisor', id },
    );
    return ok({ id, accion: sol.accion, aprobador: { id: s.id, nombre: s.nombre }, expiraEn: expiraEn.toISOString() });
  }

  private auditar(
    sesion: SesionUsuario,
    ip: string,
    accion: string,
    aprobacionId: string | null,
    valorNuevo: Record<string, unknown>,
    entidad: { tipo: string; id: string | null } = { tipo: 'aprobacion_supervisor', id: null },
  ): Promise<void> {
    return this.auditoria.registrar({
      modulo: 'SEGURIDAD',
      accion,
      entidad: entidad.tipo,
      entidadId: entidad.id,
      usuarioId: sesion.usuarioId,
      terminalId: sesion.terminal?.id ?? null,
      ip,
      valorNuevo,
      aprobacionId,
    });
  }
}