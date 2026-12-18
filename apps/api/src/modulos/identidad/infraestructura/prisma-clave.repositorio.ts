import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import type { ClaveRepositorio } from '../aplicacion/puertos';

@Injectable()
export class PrismaClaveRepositorio implements ClaveRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  async obtenerHashActual(usuarioId: string): Promise<{ username: string; passwordHash: string } | null> {
    const u = await this.prisma.cliente.usuario.findUnique({
      where: { id: usuarioId },
      select: { username: true, password_hash: true },
    });
    return u ? { username: u.username, passwordHash: u.password_hash } : null;
  }

  async guardarNuevaClave(usuarioId: string, passwordHash: string, ahora: Date): Promise<void> {
    await this.prisma.cliente.usuario.update({
      where: { id: usuarioId },
      data: { password_hash: passwordHash, debe_cambiar_clave: false, password_cambiado_en: ahora },
    });
  }
}