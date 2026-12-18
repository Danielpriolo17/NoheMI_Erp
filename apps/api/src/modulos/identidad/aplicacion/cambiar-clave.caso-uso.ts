import { Inject, Injectable } from '@nestjs/common';
import { type AsyncResult, type DomainError, domainError, err, ok } from '@nohemi/domain-core';
import { RELOJ, type Reloj } from '../../../comun/tiempo/reloj';
import { AUDITORIA, type RegistroAuditoria } from '../../auditoria/auditoria.puerto';
import { validarNuevaClave } from '../dominio/politica-clave';
import type { SesionUsuario } from '../dominio/sesion';
import {
  type AlmacenSesiones, CLAVES, type ClaveRepositorio, GENERADOR_HASH, type GeneradorHash, HASHER, type Hasher, SESIONES,
} from './puertos';

export interface ComandoCambiarClave {
  readonly actual: string;
  readonly nueva: string;
  readonly ip: string;
}

/**
 * RNF-03 · Cambio de contraseña: verifica la actual, aplica la política, guarda el
 * nuevo hash Argon2id y REVOCA todas las sesiones del usuario (incluida la actual).
 */
@Injectable()
export class CambiarClave {
  constructor(
    @Inject(CLAVES) private readonly claves: ClaveRepositorio,
    @Inject(HASHER) private readonly hasher: Hasher,
    @Inject(GENERADOR_HASH) private readonly generador: GeneradorHash,
    @Inject(SESIONES) private readonly sesiones: AlmacenSesiones,
    @Inject(AUDITORIA) private readonly auditoria: RegistroAuditoria,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  async ejecutar(sesion: SesionUsuario, cmd: ComandoCambiarClave): AsyncResult<{ sesionesRevocadas: number }, DomainError> {
    const actual = await this.claves.obtenerHashActual(sesion.usuarioId);
    if (!actual) return err(domainError('NO_AUTENTICADO', 'Usuario inexistente'));

    if (!(await this.hasher.verificar(actual.passwordHash, cmd.actual))) {
      await this.auditar(sesion, cmd.ip, 'CAMBIO_CLAVE_FALLIDO', { motivo: 'clave_actual_incorrecta' });
      return err(domainError('CREDENCIALES_INVALIDAS', 'La contraseña actual no es correcta'));
    }
    const politica = validarNuevaClave(cmd.nueva, actual.username);
    if (!politica.ok) return politica;

    await this.claves.guardarNuevaClave(sesion.usuarioId, await this.generador.generar(cmd.nueva), this.reloj.ahora());
    const sesionesRevocadas = await this.sesiones.revocarTodasDelUsuario(sesion.usuarioId);
    await this.auditar(sesion, cmd.ip, 'CAMBIO_CLAVE', { sesionesRevocadas });
    return ok({ sesionesRevocadas });
  }

  private auditar(s: SesionUsuario, ip: string, accion: string, valorNuevo: Record<string, unknown>): Promise<void> {
    return this.auditoria.registrar({
      modulo: 'SEGURIDAD',
      accion,
      entidad: 'usuario',
      entidadId: s.usuarioId,
      usuarioId: s.usuarioId,
      terminalId: s.terminal?.id ?? null,
      ip,
      valorNuevo,
    });
  }
}