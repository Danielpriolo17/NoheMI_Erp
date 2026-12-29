import { Inject, Injectable } from '@nestjs/common';
import { type AperturaTurnoValidada, type EstadoCaja, type TurnoCaja, contextoAperturaTurno } from '@nohemi/contracts';
import { type AsyncResult, type DomainError, domainError, err, ok } from '@nohemi/domain-core';
import { ConsumirAprobacion } from '../../autorizacion/aplicacion/consumir-aprobacion';
import { AUDITORIA, type RegistroAuditoria } from '../../auditoria/auditoria.puerto';
import { type SesionUsuario, tienePermiso } from '../../identidad/dominio/sesion';
import { evaluarApertura, parametroDinero, validarBase } from '../dominios/turnos';
import { TURNOS, type TurnosRepositorio } from './puertos';

const MENSAJES_DUPLICADO: Record<string, string> = {
  turno_caja_terminal_abierto_id_key: 'La terminal ya tiene un turno abierto',
  turno_caja_cajero_abierto_id_key: 'Ya tiene un turno abierto en otra terminal',
};

/**
 * RF-18 · Apertura del turno de caja. La terminal de la sesión es la caja; la base la entrega un
 * supervisor (o tesorería) que se identifica en la misma pantalla: la autorización consumida queda
 * atada a la terminal y al valor exacto, y la base de datos exige que quien entrega no sea el cajero.
 * Sin turno abierto, la base de datos rechaza facturas y pagos de la terminal.
 */
@Injectable()
export class AdministrarTurnos {
  constructor(
    @Inject(TURNOS) private readonly repo: TurnosRepositorio,
    private readonly aprobaciones: ConsumirAprobacion,
    @Inject(AUDITORIA) private readonly auditoria: RegistroAuditoria,
  ) {}

  private async parametros() {
    const p = await this.repo.parametros();
    return { baseSugerida: parametroDinero(p.baseSugerida, '200000'), baseMaxima: parametroDinero(p.baseMaxima, '2000000') };
  }

  private operaSucursal = (s: SesionUsuario, sucursalId: string) => s.sucursales.length === 0 || s.sucursales.includes(sucursalId);

  async estado(s: SesionUsuario): Promise<EstadoCaja> {
    const [terminal, propio, parametros] = await Promise.all([
      s.terminal ? this.repo.terminal(s.terminal.id) : Promise.resolve(null),
      this.repo.turnoDeCajero(s.usuarioId),
      this.parametros(),
    ]);
    const turno = terminal ? await this.repo.turnoDeTerminal(terminal.id) : null;
    const apertura = evaluarApertura({
      terminal,
      operaSucursal: terminal ? this.operaSucursal(s, terminal.sucursalId) : false,
      turnoTerminal: turno ? { id: turno.id, cajeroId: turno.cajero.id, terminalCodigo: turno.terminal.codigo, abiertoEn: new Date(turno.abiertoEn) } : null,
      turnoCajero: propio && propio.id !== turno?.id ? propio : null,
      puedeCrear: tienePermiso(s, 'caja:crear'),
    });
    return {
      terminal: terminal ? { id: terminal.id, codigo: terminal.codigo, nombre: terminal.nombre, tipo: terminal.tipo, sucursal: { id: terminal.sucursalId, nombre: terminal.sucursal } } : null,
      turno,
      esPropio: turno?.cajero.id === s.usuarioId,
      turnoEnOtraTerminal: propio && propio.id !== turno?.id ? { terminal: propio.terminalCodigo, abiertoEn: propio.abiertoEn.toISOString() } : null,
      puedeAbrir: apertura.puede,
      motivo: turno ? null : apertura.motivo,
      ...parametros,
    };
  }

  async abrir(s: SesionUsuario, d: AperturaTurnoValidada, ip: string): AsyncResult<TurnoCaja, DomainError> {
    const actual = await this.estado(s);
    if (!actual.puedeAbrir || !actual.terminal) return err(domainError('TRANSICION_INVALIDA', actual.motivo ?? 'No es posible abrir turno en esta terminal'));
    const base = validarBase(d.baseInicial, actual.baseMaxima);
    if (!base.ok) return base;
    const terminal = actual.terminal;

    const a = await this.aprobaciones.ejecutar({
      aprobacionId: d.aprobacionId,
      solicitanteId: s.usuarioId,
      accion: 'caja:entregar_base',
      recursoId: terminal.id,
      contexto: contextoAperturaTurno(terminal.id, base.value),
    });
    if (!a.ok) return a;
    if (a.value.aprobadorId === s.usuarioId) return err(domainError('PROHIBIDO', 'Quien entrega la base no puede ser el mismo cajero'));

    const r = await this.repo.abrir({
      terminalId: terminal.id,
      sucursalId: terminal.sucursal.id,
      cajeroId: s.usuarioId,
      baseInicial: base.value,
      baseEntregadaPorId: a.value.aprobadorId,
      aprobacionId: d.aprobacionId,
      observaciones: d.observaciones,
    });
    if (!r.ok) {
      const restriccion = r.error.detalle?.restriccion;
      const mensaje = typeof restriccion === 'string' ? MENSAJES_DUPLICADO[restriccion] : undefined;
      return mensaje ? err(domainError('DUPLICADO', mensaje)) : r;
    }
    await this.auditoria.registrar({
      modulo: 'CAJA',
      accion: 'ABRIR_TURNO',
      entidad: 'turno_caja',
      entidadId: r.value.id,
      documento: terminal.codigo,
      usuarioId: s.usuarioId,
      terminalId: terminal.id,
      ip,
      valorAnterior: null,
      valorNuevo: { baseInicial: base.value, entregadaPor: r.value.baseEntregadaPor.nombre, aprobacionId: d.aprobacionId, observaciones: d.observaciones },
    });
    return ok(r.value);
  }
}