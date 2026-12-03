import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import type { AutorizacionUsuario, CredencialesUsuario, TerminalAcceso, UsuarioRepositorio } from '../aplicacion/puertos';

@Injectable()
export class PrismaUsuarioRepositorio implements UsuarioRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  async buscarCredenciales(username: string): Promise<CredencialesUsuario | null> {
    const u = await this.prisma.cliente.usuario.findUnique({ where: { username } });
    if (!u) return null;
    return {
      id: u.id,
      username: u.username,
      nombre: u.nombre_completo,
      passwordHash: u.password_hash,
      estado: u.estado,
      intentosFallidos: u.intentos_fallidos,
      bloqueadoHasta: u.bloqueado_hasta,
      esSupervisor: u.es_supervisor,
      debeCambiarClave: u.debe_cambiar_clave,
    };
  }

  async guardarIntentoFallido(usuarioId: string, intentos: number, bloqueadoHasta: Date | null): Promise<void> {
    await this.prisma.cliente.usuario.update({
      where: { id: usuarioId },
      data: { intentos_fallidos: intentos, bloqueado_hasta: bloqueadoHasta },
    });
  }

  async registrarAccesoExitoso(usuarioId: string, ahora: Date): Promise<void> {
    await this.prisma.cliente.usuario.update({
      where: { id: usuarioId },
      data: { intentos_fallidos: 0, bloqueado_hasta: null, ultimo_acceso_en: ahora },
    });
  }

  async cargarAutorizacion(usuarioId: string): Promise<AutorizacionUsuario> {
    const [roles, sucursales] = await Promise.all([
      this.prisma.cliente.usuarioRol.findMany({
        where: { usuario_id: usuarioId, rol: { estado: 'ACTIVO' } },
        select: {
          rol: {
            select: {
              codigo: true,
              horario_accesos: { select: { dia_semana: true, hora_inicio: true, hora_fin: true } },
              rol_permisos: { select: { alcance: true, permiso: { select: { codigo: true, tipo: true } } } },
            },
          },
        },
      }),
      this.prisma.cliente.usuarioSucursal.findMany({ where: { usuario_id: usuarioId }, select: { sucursal_id: true } }),
    ]);
    return {
      roles: roles.map(({ rol }) => ({
        codigo: rol.codigo,
        ventanas: rol.horario_accesos.map((h) => ({ diaSemana: h.dia_semana, inicio: h.hora_inicio, fin: h.hora_fin })),
      })),
      asignaciones: roles.flatMap(({ rol }) =>
        rol.rol_permisos.map((rp) => ({ codigo: rp.permiso.codigo, alcance: rp.alcance, tipo: rp.permiso.tipo })),
      ),
      sucursales: sucursales.map((s) => s.sucursal_id),
    };
  }

  async buscarTerminal(codigo: string): Promise<TerminalAcceso | null> {
    const t = await this.prisma.cliente.terminal.findUnique({ where: { codigo } });
    return t
      ? { id: t.id, codigo: t.codigo, sucursalId: t.sucursal_id, inactividadMinutos: t.inactividad_minutos, activa: t.estado === 'ACTIVO' }
      : null;
  }
}