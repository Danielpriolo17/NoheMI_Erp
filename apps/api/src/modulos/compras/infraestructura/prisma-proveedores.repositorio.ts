import { Injectable } from '@nestjs/common';
import type { Prisma } from '@nohemi/db';
import type { EdicionProveedorValidada, ProveedorDetalle, ProveedorResumen, RegimenTributario, TipoIdentificacion } from '@nohemi/contracts';
import { formatoNit } from '@nohemi/domain-core';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import type { CondicionesPersistibles, DatosTerceroPersistible, ProveedoresRepositorio, TerceroExistente } from '../aplicacion/puertos';

const ABIERTAS = ['APROBADA', 'RECIBIDA_PARCIAL'] as const;

const incluirResumen = {
  tercero: true,
  _count: { select: { orden_compras: { where: { estado: { in: ['APROBADA', 'RECIBIDA_PARCIAL'] } } } } },
} satisfies Prisma.ProveedorInclude;
type FilaResumen = Prisma.ProveedorGetPayload<{ include: typeof incluirResumen }>;

const datosTercero = (t: Omit<DatosTerceroPersistible, 'tipoIdentificacion' | 'numeroIdentificacion' | 'dv'>) => ({
  razon_social: t.razonSocial,
  email: t.email,
  telefono: t.telefono,
  direccion: t.direccion,
  ciudad: t.ciudad,
  regimen: t.regimen,
  responsabilidades_fiscales: [...t.responsabilidadesFiscales],
});

const datosCondiciones = (c: CondicionesPersistibles) => ({
  plazo_dias: c.plazoDias,
  tiempo_entrega_dias: c.tiempoEntregaDias,
  descuento_pactado_pct: c.descuentoPactadoPct,
  pronto_pago_pct: c.prontoPagoPct,
  pronto_pago_dias: c.prontoPagoDias,
});

function resumen(p: FilaResumen): ProveedorResumen {
  return {
    id: p.id,
    tipoIdentificacion: p.tercero.tipo_identificacion,
    numeroIdentificacion: p.tercero.numero_identificacion,
    dv: p.tercero.dv,
    identificacion: formatoNit(p.tercero.numero_identificacion, p.tercero.dv),
    razonSocial: p.tercero.razon_social,
    ciudad: p.tercero.ciudad,
    telefono: p.tercero.telefono,
    email: p.tercero.email,
    plazoDias: p.plazo_dias,
    tiempoEntregaDias: p.tiempo_entrega_dias,
    descuentoPactadoPct: p.descuento_pactado_pct.toString(),
    estado: p.estado,
    ordenesAbiertas: p._count.orden_compras,
  };
}

@Injectable()
export class PrismaProveedoresRepositorio implements ProveedoresRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  async terceroPorIdentificacion(tipo: TipoIdentificacion, numero: string): Promise<TerceroExistente | null> {
    const t = await this.prisma.cliente.tercero.findUnique({
      where: { tipo_identificacion_numero_identificacion: { tipo_identificacion: tipo, numero_identificacion: numero } },
      select: { id: true, razon_social: true, proveedor: { select: { id: true } } },
    });
    return t ? { id: t.id, razonSocial: t.razon_social, proveedorId: t.proveedor?.id ?? null } : null;
  }

  async crear(d: { terceroId: string | null; tercero: DatosTerceroPersistible; condiciones: CondicionesPersistibles; creadoPorId: string }) {
    return this.prisma.cliente.$transaction(async (tx) => {
      const terceroId = d.terceroId
        ? (await tx.tercero.update({ where: { id: d.terceroId }, data: { ...datosTercero(d.tercero), dv: d.tercero.dv }, select: { id: true } })).id
        : (
            await tx.tercero.create({
              data: {
                tipo_identificacion: d.tercero.tipoIdentificacion,
                numero_identificacion: d.tercero.numeroIdentificacion,
                dv: d.tercero.dv,
                ...datosTercero(d.tercero),
                creado_por_id: d.creadoPorId,
              },
              select: { id: true },
            })
          ).id;
      return tx.proveedor.create({
        data: { tercero_id: terceroId, ...datosCondiciones(d.condiciones), creado_por_id: d.creadoPorId },
        select: { id: true },
      });
    });
  }

  async actualizar(id: string, d: EdicionProveedorValidada): Promise<Record<string, unknown> | null> {
    return this.prisma.cliente.$transaction(async (tx) => {
      const p = await tx.proveedor.findUnique({ where: { id }, include: { tercero: true } });
      if (!p) return null;
      const { estado, plazoDias, tiempoEntregaDias, descuentoPactadoPct, prontoPagoPct, prontoPagoDias, ...contacto } = d;
      await tx.tercero.update({ where: { id: p.tercero_id }, data: datosTercero(contacto) });
      await tx.proveedor.update({
        where: { id },
        data: { estado, ...datosCondiciones({ plazoDias, tiempoEntregaDias, descuentoPactadoPct, prontoPagoPct, prontoPagoDias }) },
      });
      return {
        razonSocial: p.tercero.razon_social,
        email: p.tercero.email,
        telefono: p.tercero.telefono,
        direccion: p.tercero.direccion,
        ciudad: p.tercero.ciudad,
        regimen: p.tercero.regimen,
        responsabilidadesFiscales: p.tercero.responsabilidades_fiscales,
        estado: p.estado,
        plazoDias: p.plazo_dias,
        tiempoEntregaDias: p.tiempo_entrega_dias,
        descuentoPactadoPct: p.descuento_pactado_pct.toString(),
        prontoPagoPct: p.pronto_pago_pct.toString(),
        prontoPagoDias: p.pronto_pago_dias,
      };
    });
  }

  ordenesAbiertas(id: string): Promise<number> {
    return this.prisma.cliente.ordenCompra.count({ where: { proveedor_id: id, estado: { in: [...ABIERTAS] } } });
  }

  async listar(f: { q?: string | undefined; estado: 'ACTIVO' | 'INACTIVO' | 'TODOS' }, limite: number): Promise<ProveedorResumen[]> {
    const q = f.q?.trim();
    const digitos = q?.replace(/[.\s-]/g, '');
    const filas = await this.prisma.cliente.proveedor.findMany({
      where: {
        ...(f.estado === 'TODOS' ? {} : { estado: f.estado }),
        ...(q
          ? {
              tercero: {
                OR: [
                  { razon_social: { contains: q, mode: 'insensitive' as const } },
                  ...(digitos ? [{ numero_identificacion: { startsWith: digitos.toUpperCase() } }] : []),
                ],
              },
            }
          : {}),
      },
      include: incluirResumen,
      orderBy: { tercero: { razon_social: 'asc' } },
      take: limite,
    });
    return filas.map(resumen);
  }

  async detalle(id: string): Promise<ProveedorDetalle | null> {
    const p = await this.prisma.cliente.proveedor.findUnique({
      where: { id },
      include: {
        ...incluirResumen,
        creado_por: { select: { nombre_completo: true } },
        proveedor_productos: {
          include: { producto: { select: { id: true, sku: true, nombre: true, unidad_base: { select: { codigo: true } } } } },
          orderBy: { producto: { nombre: 'asc' } },
          take: 500,
        },
      },
    });
    if (!p) return null;
    return {
      ...resumen(p),
      direccion: p.tercero.direccion,
      regimen: (p.tercero.regimen as RegimenTributario | null) ?? null,
      responsabilidadesFiscales: p.tercero.responsabilidades_fiscales,
      prontoPagoPct: p.pronto_pago_pct.toString(),
      prontoPagoDias: p.pronto_pago_dias,
      creadoPor: p.creado_por.nombre_completo,
      creadoEn: p.creado_en.toISOString(),
      productos: p.proveedor_productos.map((x) => ({
        producto: { id: x.producto.id, sku: x.producto.sku, nombre: x.producto.nombre, unidadBase: x.producto.unidad_base.codigo },
        referenciaProveedor: x.referencia_proveedor,
        ultimoCosto: x.ultimo_costo.toString(),
        tiempoEntregaDias: x.tiempo_entrega_dias,
      })),
    };
  }
}