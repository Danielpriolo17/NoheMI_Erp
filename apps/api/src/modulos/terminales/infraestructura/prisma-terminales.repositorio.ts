import { Injectable } from '@nestjs/common';
import { type EstadoRegistro, Perifericos, type Sucursal } from '@nohemi/contracts';
import { Prisma } from '@nohemi/db';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import type { ConsecutivoActivo } from '../dominio/terminal';
import type { DatosTerminal, FilaTerminal, TerminalesRepositorio } from '../aplicacion/puertos';

/** Un JSON de periféricos inválido o antiguo se presenta como "sin periféricos" en vez de romper la lista. */
const perifericosDe = (json: unknown): Perifericos => {
  const r = Perifericos.safeParse(json);
  return r.success ? r.data : { cajonMonedero: false, lectorCodigoBarras: false };
};

const datosPrisma = (d: DatosTerminal) => ({
  nombre: d.nombre,
  tipo: d.tipo,
  sucursal_id: d.sucursalId,
  bodega_descarga_id: d.bodegaDescargaId,
  tope_efectivo: d.topeEfectivo === null ? null : new Prisma.Decimal(d.topeEfectivo),
  inactividad_minutos: d.inactividadMinutos,
  config_perifericos: d.perifericos as Prisma.InputJsonObject,
});

@Injectable()
export class PrismaTerminalesRepositorio implements TerminalesRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  async listar(): Promise<FilaTerminal[]> {
    const filas = await this.prisma.cliente.terminal.findMany({
      orderBy: [{ estado: 'asc' }, { codigo: 'asc' }],
      include: {
        sucursal: { select: { id: true, codigo: true, nombre: true } },
        bodega_descarga: { select: { id: true, codigo: true, nombre: true } },
      },
    });
    return filas.map((t) => ({
      id: t.id,
      codigo: t.codigo,
      nombre: t.nombre,
      tipo: t.tipo,
      sucursal: t.sucursal,
      bodegaDescarga: t.bodega_descarga,
      topeEfectivo: t.tope_efectivo?.toFixed(2) ?? null,
      inactividadMinutos: t.inactividad_minutos,
      perifericos: perifericosDe(t.config_perifericos),
      estado: t.estado,
    }));
  }

  async consecutivosActivos(): Promise<ConsecutivoActivo[]> {
    const filas = await this.prisma.cliente.consecutivo.findMany({
      where: { estado: 'ACTIVO' },
      select: { id: true, tipo_documento: true, prefijo: true, terminal_id: true, sucursal_id: true },
    });
    return filas.map((c) => ({
      id: c.id,
      tipoDocumento: c.tipo_documento,
      prefijo: c.prefijo,
      terminalId: c.terminal_id,
      sucursalId: c.sucursal_id,
      alcance: c.terminal_id ? 'TERMINAL' : c.sucursal_id ? 'SUCURSAL' : 'GLOBAL',
    }));
  }

  async listarSucursales(): Promise<Sucursal[]> {
    const filas = await this.prisma.cliente.sucursal.findMany({
      where: { estado: 'ACTIVO' },
      orderBy: { codigo: 'asc' },
      include: {
        bodegas: {
          where: { estado: 'ACTIVO', es_virtual: false },
          orderBy: { codigo: 'asc' },
          select: { id: true, codigo: true, nombre: true, tipo: true, permite_facturacion: true },
        },
      },
    });
    return filas.map((s) => ({
      id: s.id,
      codigo: s.codigo,
      nombre: s.nombre,
      bodegas: s.bodegas.map((b) => ({ id: b.id, codigo: b.codigo, nombre: b.nombre, tipo: b.tipo, permiteFacturacion: b.permite_facturacion })),
    }));
  }

  async buscar(id: string) {
    const t = await this.prisma.cliente.terminal.findUnique({
      where: { id },
      select: { id: true, codigo: true, sucursal_id: true, _count: { select: { consecutivos: true } } },
    });
    return t ? { id: t.id, codigo: t.codigo, sucursalId: t.sucursal_id, consecutivosPropios: t._count.consecutivos } : null;
  }

  async existeCodigo(codigo: string): Promise<boolean> {
    return (await this.prisma.cliente.terminal.count({ where: { codigo } })) > 0;
  }

  async buscarSucursal(id: string) {
    const s = await this.prisma.cliente.sucursal.findUnique({ where: { id }, select: { estado: true } });
    return s ? { activa: s.estado === 'ACTIVO' } : null;
  }

  async buscarBodega(id: string) {
    const b = await this.prisma.cliente.bodega.findUnique({ where: { id }, select: { sucursal_id: true, estado: true, permite_facturacion: true } });
    return b ? { sucursalId: b.sucursal_id, activa: b.estado === 'ACTIVO', permiteFacturacion: b.permite_facturacion } : null;
  }

  async crear(codigo: string, d: DatosTerminal): Promise<{ id: string }> {
    return this.prisma.cliente.terminal.create({ data: { codigo, ...datosPrisma(d) }, select: { id: true } });
  }

  async actualizar(id: string, d: DatosTerminal & { readonly estado: EstadoRegistro }): Promise<void> {
    await this.prisma.cliente.terminal.update({ where: { id }, data: { ...datosPrisma(d), estado: d.estado } });
  }
}