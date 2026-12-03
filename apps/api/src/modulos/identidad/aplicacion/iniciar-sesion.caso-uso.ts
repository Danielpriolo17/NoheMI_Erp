import { Inject, Injectable } from '@nestjs/common';
import { type AsyncResult, type DomainError, domainError, err, ok, pipeAsync } from '@nohemi/domain-core';
import { ENTORNO, type Entorno } from '../../../config/entorno';
import { RELOJ, type Reloj } from '../../../comun/tiempo/reloj';
import { AUDITORIA, type RegistroAuditoria } from '../../auditoria/auditoria.puerto';
import { dentroDeHorario, registrarIntentoFallido, verificarCuentaHabilitada } from '../dominio/politica-acceso';
import { combinarPermisos, type SesionUsuario } from '../dominio/sesion';
import {
  type AlmacenSesiones, type AutorizacionUsuario, type CredencialesUsuario, HASHER, type Hasher, SESIONES, type TerminalAcceso,
  USUARIOS, type UsuarioRepositorio,
} from './puertos';

export interface ComandoIniciarSesion {
  readonly username: string;
  readonly password: string;
  readonly terminal?: string | undefined;
  readonly ip: string;
}

const CREDENCIALES = (): DomainError => domainError('CREDENCIALES_INVALIDAS', 'Usuario o contraseña incorrectos');

interface Contexto {
  readonly usuario: CredencialesUsuario;
  readonly autorizacion?: AutorizacionUsuario;
  readonly terminal?: TerminalAcceso | null;
}

/**
 * RF-01 · Inicio de sesión (Railway Oriented Programming):
 * buscar → cuenta habilitada → contraseña → autorización y horario → terminal → crear sesión.
 * Cada desvío al riel de fallo queda en la bitácora inmutable.
 */
@Injectable()
export class IniciarSesion {
  constructor(
    @Inject(USUARIOS) private readonly usuarios: UsuarioRepositorio,
    @Inject(SESIONES) private readonly sesiones: AlmacenSesiones,
    @Inject(HASHER) private readonly hasher: Hasher,
    @Inject(AUDITORIA) private readonly auditoria: RegistroAuditoria,
    @Inject(RELOJ) private readonly reloj: Reloj,
    @Inject(ENTORNO) private readonly entorno: Entorno,
  ) {}

  ejecutar(cmd: ComandoIniciarSesion): AsyncResult<{ token: string; sesion: SesionUsuario }, DomainError> {
    const ahora = this.reloj.ahora();
    return pipeAsync(
      this.buscar(cmd),
      (ctx: Contexto) => this.verificarHabilitada(ctx, cmd, ahora),
      (ctx: Contexto) => this.verificarClave(ctx, cmd, ahora),
      (ctx: Contexto) => this.autorizar(ctx, cmd, ahora),
      (ctx: Contexto) => this.resolverTerminal(ctx, cmd),
      (ctx: Contexto) => this.crearSesion(ctx, cmd, ahora),
    );
  }

  private async buscar(cmd: ComandoIniciarSesion): AsyncResult<Contexto, DomainError> {
    const usuario = await this.usuarios.buscarCredenciales(cmd.username);
    if (usuario) return ok({ usuario });
    await this.hasher.simularVerificacion(cmd.password);
    await this.auditar('LOGIN_FALLIDO', null, cmd, { motivo: 'usuario_inexistente', username: cmd.username });
    return err(CREDENCIALES());
  }

  private async verificarHabilitada(ctx: Contexto, cmd: ComandoIniciarSesion, ahora: Date): AsyncResult<Contexto, DomainError> {
    const r = verificarCuentaHabilitada(ctx.usuario, ahora);
    if (r.ok) return ok(ctx);
    await this.hasher.simularVerificacion(cmd.password);
    await this.auditar('LOGIN_RECHAZADO', ctx.usuario.id, cmd, { motivo: r.error.codigo });
    return r;
  }

  private async verificarClave(ctx: Contexto, cmd: ComandoIniciarSesion, ahora: Date): AsyncResult<Contexto, DomainError> {
    if (await this.hasher.verificar(ctx.usuario.passwordHash, cmd.password)) return ok(ctx);
    const fallo = registrarIntentoFallido(ctx.usuario, ahora);
    await this.usuarios.guardarIntentoFallido(ctx.usuario.id, fallo.intentosFallidos, fallo.bloqueadoHasta);
    await this.auditar('LOGIN_FALLIDO', ctx.usuario.id, cmd, { motivo: 'clave_incorrecta' });
    if (fallo.bloqueadaAhora) {
      await this.auditar('USUARIO_BLOQUEADO', ctx.usuario.id, cmd, { hasta: fallo.bloqueadoHasta?.toISOString() ?? null });
      return err(domainError('CUENTA_BLOQUEADA', 'Demasiados intentos fallidos: cuenta bloqueada temporalmente'));
    }
    return err(CREDENCIALES());
  }

  private async autorizar(ctx: Contexto, cmd: ComandoIniciarSesion, ahora: Date): AsyncResult<Contexto, DomainError> {
    const autorizacion = await this.usuarios.cargarAutorizacion(ctx.usuario.id);
    if (autorizacion.roles.length === 0) {
      await this.auditar('LOGIN_RECHAZADO', ctx.usuario.id, cmd, { motivo: 'SIN_ROLES' });
      return err(domainError('SIN_ROLES', 'El usuario no tiene roles asignados'));
    }
    if (!dentroDeHorario(autorizacion.roles.map((r) => r.ventanas), ahora, this.entorno.ZONA_HORARIA)) {
      await this.auditar('LOGIN_RECHAZADO', ctx.usuario.id, cmd, { motivo: 'FUERA_DE_HORARIO' });
      return err(domainError('FUERA_DE_HORARIO', 'Acceso no permitido en este horario para sus roles'));
    }
    return ok({ ...ctx, autorizacion });
  }

  private async resolverTerminal(ctx: Contexto, cmd: ComandoIniciarSesion): AsyncResult<Contexto, DomainError> {
    if (!cmd.terminal) return ok({ ...ctx, terminal: null });
    const terminal = await this.usuarios.buscarTerminal(cmd.terminal);
    const sucursales = ctx.autorizacion?.sucursales ?? [];
    const valida = terminal?.activa && (sucursales.length === 0 || sucursales.includes(terminal.sucursalId));
    if (!terminal || !valida) {
      await this.auditar('LOGIN_RECHAZADO', ctx.usuario.id, cmd, { motivo: 'TERMINAL_INVALIDA', terminal: cmd.terminal });
      return err(domainError('TERMINAL_INVALIDA', 'Terminal inexistente, inactiva o de una sucursal no autorizada'));
    }
    return ok({ ...ctx, terminal });
  }

  private async crearSesion(ctx: Contexto, cmd: ComandoIniciarSesion, ahora: Date): AsyncResult<{ token: string; sesion: SesionUsuario }, DomainError> {
    const a = ctx.autorizacion as AutorizacionUsuario;
    const minutos = ctx.terminal?.inactividadMinutos ?? this.entorno.SESION_INACTIVIDAD_MIN;
    const creada = await this.sesiones.crear({
      usuarioId: ctx.usuario.id,
      username: ctx.usuario.username,
      nombre: ctx.usuario.nombre,
      esSupervisor: ctx.usuario.esSupervisor,
      debeCambiarClave: ctx.usuario.debeCambiarClave,
      roles: a.roles.map((r) => r.codigo),
      permisos: combinarPermisos(a.asignaciones.filter((p) => p.tipo === 'ACCION')),
      capacidades: [...new Set(a.asignaciones.filter((p) => p.tipo === 'CAMPO').map((p) => p.codigo))],
      sucursales: [...a.sucursales],
      terminal: ctx.terminal ? { id: ctx.terminal.id, codigo: ctx.terminal.codigo } : null,
      inactividadSegundos: minutos * 60,
      creadaEn: ahora.toISOString(),
      expiraAbsolutaEn: new Date(ahora.getTime() + this.entorno.SESION_MAXIMA_HORAS * 3_600_000).toISOString(),
    });
    await this.usuarios.registrarAccesoExitoso(ctx.usuario.id, ahora);
    await this.auditar('LOGIN', ctx.usuario.id, cmd, { roles: creada.sesion.roles.join(',') }, ctx.terminal?.id);
    return ok(creada);
  }

  private auditar(
    accion: string,
    usuarioId: string | null,
    cmd: ComandoIniciarSesion,
    valorNuevo: Record<string, unknown>,
    terminalId?: string,
  ): Promise<void> {
    return this.auditoria.registrar({
      modulo: 'SEGURIDAD',
      accion,
      entidad: 'usuario',
      entidadId: usuarioId,
      usuarioId,
      terminalId: terminalId ?? null,
      ip: cmd.ip,
      valorNuevo,
    });
  }
}