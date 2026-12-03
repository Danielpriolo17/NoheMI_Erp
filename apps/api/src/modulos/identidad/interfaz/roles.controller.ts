import { Controller, Get } from '@nestjs/common';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import { RequierePermiso } from './decoradores';

/** Consulta de la matriz RBAC vigente (base de la pantalla de administración de roles). */
@Controller('seguridad/roles')
export class RolesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @RequierePermiso('seguridad:leer')
  async listar() {
    const roles = await this.prisma.cliente.rol.findMany({
      orderBy: { codigo: 'asc' },
      select: {
        codigo: true,
        nombre: true,
        descripcion: true,
        es_sistema: true,
        rol_permisos: { select: { alcance: true, permiso: { select: { codigo: true } } }, orderBy: { permiso: { codigo: 'asc' } } },
      },
    });
    return roles.map((r) => ({
      codigo: r.codigo,
      nombre: r.nombre,
      descripcion: r.descripcion,
      esSistema: r.es_sistema,
      permisos: r.rol_permisos.map((rp) => ({ codigo: rp.permiso.codigo, alcance: rp.alcance })),
    }));
  }
}