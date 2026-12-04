import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@nohemi/db';
import { RELOJ, type Reloj } from '../../../comun/tiempo/reloj';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import type { Supervisor, SupervisorRepositorio } from '../aplicacion/puertos';

const SELECCION = {
  id: true,
  username: true,
  nombre_completo: true,
  estado: true,
  bloqueado_hasta: true,
  es_supervisor: true,
  password_hash: true,
  totp_secret_enc: true,
  usuario_rol_usuario: {
    where: { rol: { estado: 'ACTIVO' } },
    select: { rol: { select: { rol_permisos: { where: { permiso: { tipo: 'ACCION' } }, select: { permiso: { select: { codigo: true } } } } } } },
  },
} as const satisfies Prisma.UsuarioSelect;

type FilaSupervisor = Prisma.UsuarioGetPayload<{ select: typeof SELECCION }>;

@Injectable()
export class PrismaSupervisorRepositorio implements SupervisorRepositorio {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  async buscarPorUsername(username: string): Promise<Supervisor | null> {
    return this.mapear(await this.prisma.cliente.usuario.findUnique({ where: { username }, select: SELECCION }));
  }

  async buscarPorId(id: string): Promise<Supervisor | null> {
    return this.mapear(await this.prisma.cliente.usuario.findUnique({ where: { id }, select: SELECCION }));
  }

  async guardarSecretoTotp(usuarioId: string, cifrado: Buffer): Promise<void> {
    await this.prisma.cliente.usuario.update({ where: { id: usuarioId }, data: { totp_secret_enc: new Uint8Array(cifrado) } });
  }

  private mapear(u: FilaSupervisor | null): Supervisor | null {
    if (!u) return null;
    const bloqueadoPorLogin = u.bloqueado_hasta !== null && u.bloqueado_hasta > this.reloj.ahora();
    return {
      id: u.id,
      username: u.username,
      nombre: u.nombre_completo,
      // Una cuenta bloqueada o inactiva no puede autorizar nada
      activo: u.estado === 'ACTIVO' && !bloqueadoPorLogin,
      esSupervisor: u.es_supervisor,
      passwordHash: u.password_hash,
      totpCifrado: u.totp_secret_enc ? Buffer.from(u.totp_secret_enc) : null,
      permisos: [...new Set(u.usuario_rol_usuario.flatMap((ur) => ur.rol.rol_permisos.map((rp) => rp.permiso.codigo)))],
    };
  }
}