import { Inject, Injectable } from '@nestjs/common';
import { AUDITORIA, type RegistroAuditoria } from '../../auditoria/auditoria.puerto';
import type { SesionUsuario } from '../dominio/sesion';
import { type AlmacenSesiones, SESIONES } from './puertos';

@Injectable()
export class CerrarSesion {
  constructor(
    @Inject(SESIONES) private readonly sesiones: AlmacenSesiones,
    @Inject(AUDITORIA) private readonly auditoria: RegistroAuditoria,
  ) {}

  async ejecutar(token: string, sesion: SesionUsuario, ip: string): Promise<void> {
    await this.sesiones.revocar(token);
    await this.auditoria.registrar({
      modulo: 'SEGURIDAD',
      accion: 'LOGOUT',
      entidad: 'usuario',
      entidadId: sesion.usuarioId,
      usuarioId: sesion.usuarioId,
      terminalId: sesion.terminal?.id ?? null,
      ip,
    });
  }
}