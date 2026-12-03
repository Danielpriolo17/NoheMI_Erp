import type { PrismaClient } from '../generated/prisma/client';
import { CONFLICTOS_SOD, ROLES, catalogoPermisos, codigoPermiso, parsearCelda, type Accion } from './matriz-rbac';

export interface OpcionesSemilla {
  readonly admin: { readonly username: string; readonly nombre: string; readonly passwordHash: string };
}

export interface ResumenSemilla {
  readonly permisos: number;
  readonly roles: number;
  readonly asignaciones: number;
  readonly conflictos: number;
  readonly adminCreado: boolean;
}

/**
 * Semilla idempotente del Módulo 1: catálogo de permisos, roles con la matriz RBAC,
 * conflictos SoD y usuario administrador inicial.
 * Se ejecuta en UNA transacción (el trigger SoD diferido valida al confirmar).
 */
export async function sembrarSeguridad(prisma: PrismaClient, o: OpcionesSemilla): Promise<ResumenSemilla> {
  return prisma.$transaction(
    async (tx) => {
      const ids = new Map<string, string>();
      for (const p of catalogoPermisos()) {
        const r = await tx.permiso.upsert({
          where: { codigo: p.codigo },
          update: { descripcion: p.descripcion, modulo: p.modulo, tipo: p.tipo },
          create: p,
          select: { id: true },
        });
        ids.set(p.codigo, r.id);
      }
      const idPermiso = (codigo: string): string => {
        const id = ids.get(codigo);
        if (!id) throw new Error(`Permiso desconocido en la semilla: ${codigo}`);
        return id;
      };

      let asignaciones = 0;
      for (const rol of ROLES) {
        const r = await tx.rol.upsert({
          where: { codigo: rol.codigo },
          update: { nombre: rol.nombre, descripcion: rol.descripcion, es_sistema: true },
          create: { codigo: rol.codigo, nombre: rol.nombre, descripcion: rol.descripcion, es_sistema: true },
          select: { id: true },
        });
        const deseadas = new Map<string, 'PROPIO' | 'SUCURSAL' | 'GLOBAL'>();
        for (const [recurso, celda] of Object.entries(rol.matriz)) {
          for (const [accion, alcance] of parsearCelda(celda)) deseadas.set(codigoPermiso(recurso, accion as Accion), alcance);
        }
        for (const c of [...(rol.especiales ?? []), ...(rol.capacidades ?? [])]) deseadas.set(c, 'GLOBAL');

        // Los roles de sistema reflejan exactamente la matriz: se retiran permisos sobrantes
        await tx.rolPermiso.deleteMany({
          where: { rol_id: r.id, permiso_id: { notIn: [...deseadas.keys()].map(idPermiso) } },
        });
        for (const [codigo, alcance] of deseadas) {
          await tx.rolPermiso.upsert({
            where: { rol_id_permiso_id: { rol_id: r.id, permiso_id: idPermiso(codigo) } },
            update: { alcance },
            create: { rol_id: r.id, permiso_id: idPermiso(codigo), alcance },
          });
          asignaciones++;
        }
      }

      for (const c of CONFLICTOS_SOD) {
        await tx.conflictoSod.upsert({
          where: { permiso_a_id_permiso_b_id: { permiso_a_id: idPermiso(c.a), permiso_b_id: idPermiso(c.b) } },
          update: { descripcion: c.descripcion },
          create: { permiso_a_id: idPermiso(c.a), permiso_b_id: idPermiso(c.b), descripcion: c.descripcion },
        });
      }

      const existente = await tx.usuario.findUnique({ where: { username: o.admin.username }, select: { id: true } });
      let adminCreado = false;
      if (!existente) {
        const adminRol = await tx.rol.findUniqueOrThrow({ where: { codigo: 'ADMIN' }, select: { id: true } });
        await tx.usuario.create({
          data: {
            username: o.admin.username,
            nombre_completo: o.admin.nombre,
            password_hash: o.admin.passwordHash,
            es_supervisor: true,
            debe_cambiar_clave: true,
            usuario_rol_usuario: { create: { rol_id: adminRol.id } },
          },
        });
        adminCreado = true;
      }

      return {
        permisos: ids.size,
        roles: ROLES.length,
        asignaciones,
        conflictos: CONFLICTOS_SOD.length,
        adminCreado,
      };
    },
    { timeout: 60_000 },
  );
}