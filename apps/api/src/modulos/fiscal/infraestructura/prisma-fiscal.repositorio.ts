import { Injectable } from '@nestjs/common';
import type { AlcanceConsecutivo, EstadoRegistro, TipoDocumento } from '@nohemi/contracts';
import type { Prisma } from '@nohemi/db';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import type {
  Alcance, DatosConsecutivo, DatosResolucion, FilaConsecutivo, FilaResolucion, FiscalEscritura, FiscalLectura, UnidadTrabajoFiscal,
} from '../aplicacion/puertos';
import type { Candidato, ConsecutivoBloqueado, Rango, ResolucionExistente, ResolucionParaConsecutivo } from '../dominio/numeracion';

/** Columnas DATE ⇄ 'AAAA-MM-DD' (sin zona horaria: son fechas fiscales). */
const aFecha = (d: string): Date => new Date(`${d}T00:00:00Z`);
const deFecha = (d: Date): string => d.toISOString().slice(0, 10);

const alcanceDe = (c: { terminal_id: string | null; sucursal_id: string | null }): AlcanceConsecutivo =>
  c.terminal_id ? 'TERMINAL' : c.sucursal_id ? 'SUCURSAL' : 'GLOBAL';

const filtroAlcance = (a: Alcance): Prisma.ConsecutivoWhereInput =>
  a.tipo === 'TERMINAL' ? { terminal_id: a.terminalId } : a.tipo === 'SUCURSAL' ? { terminal_id: null, sucursal_id: a.sucursalId } : { terminal_id: null, sucursal_id: null };

/** Lecturas fuera de transacción. */
@Injectable()
export class PrismaFiscalLectura implements FiscalLectura {
  constructor(private readonly prisma: PrismaService) {}

  async listarResoluciones(): Promise<FilaResolucion[]> {
    const filas = await this.prisma.cliente.resolucionFiscal.findMany({
      orderBy: [{ estado: 'asc' }, { vigente_hasta: 'asc' }],
      include: { consecutivos: { select: { rango_desde: true, siguiente: true } } },
    });
    return filas.map((r) => ({
      id: r.id,
      tipoDocumento: r.tipo_documento,
      numeroResolucion: r.numero_resolucion,
      prefijo: r.prefijo,
      desde: Number(r.numero_desde),
      hasta: Number(r.numero_hasta),
      vigenteDesde: deFecha(r.vigente_desde),
      vigenteHasta: deFecha(r.vigente_hasta),
      esContingencia: r.es_contingencia,
      estado: r.estado,
      usados: r.consecutivos.reduce((s, c) => s + Number(c.siguiente - c.rango_desde), 0),
      consecutivos: r.consecutivos.length,
    }));
  }

  async listarConsecutivos(): Promise<FilaConsecutivo[]> {
    const filas = await this.prisma.cliente.consecutivo.findMany({
      orderBy: [{ estado: 'asc' }, { tipo_documento: 'asc' }, { prefijo: 'asc' }, { rango_desde: 'asc' }],
      include: {
        resolucion: { select: { id: true, numero_resolucion: true, numero_desde: true, numero_hasta: true, vigente_hasta: true } },
        sucursal: { select: { id: true, codigo: true, nombre: true } },
        terminal: { select: { id: true, codigo: true, nombre: true } },
      },
    });
    return filas.map((c) => ({
      id: c.id,
      tipoDocumento: c.tipo_documento,
      prefijo: c.prefijo,
      resolucion: c.resolucion
        ? {
            id: c.resolucion.id,
            numero: c.resolucion.numero_resolucion,
            desde: Number(c.resolucion.numero_desde),
            hasta: Number(c.resolucion.numero_hasta),
            vigenteHasta: deFecha(c.resolucion.vigente_hasta),
          }
        : null,
      alcance: alcanceDe(c),
      sucursal: c.sucursal,
      terminal: c.terminal,
      desde: Number(c.rango_desde),
      hasta: Number(c.rango_hasta),
      siguiente: Number(c.siguiente),
      estado: c.estado,
    }));
  }
}

/** Operaciones sobre un cliente transaccional. */
export class PrismaFiscalEscritura implements FiscalEscritura {
  constructor(private readonly tx: Prisma.TransactionClient) {}

  async resolucionesConPrefijo(prefijo: string): Promise<ResolucionExistente[]> {
    const filas = await this.tx.resolucionFiscal.findMany({ where: { prefijo }, select: { numero_desde: true, numero_hasta: true, numero_resolucion: true } });
    return filas.map((r) => ({ desde: Number(r.numero_desde), hasta: Number(r.numero_hasta), numeroResolucion: r.numero_resolucion }));
  }

  async crearResolucion(d: DatosResolucion): Promise<{ id: string }> {
    return this.tx.resolucionFiscal.create({
      data: {
        tipo_documento: d.tipoDocumento,
        numero_resolucion: d.numeroResolucion,
        prefijo: d.prefijo,
        numero_desde: BigInt(d.desde),
        numero_hasta: BigInt(d.hasta),
        vigente_desde: aFecha(d.vigenteDesde),
        vigente_hasta: aFecha(d.vigenteHasta),
        es_contingencia: d.esContingencia,
      },
      select: { id: true },
    });
  }

  async buscarResolucion(id: string): Promise<(ResolucionParaConsecutivo & { readonly id: string }) | null> {
    const r = await this.tx.resolucionFiscal.findUnique({ where: { id } });
    return r
      ? {
          id: r.id,
          tipoDocumento: r.tipo_documento,
          prefijo: r.prefijo,
          desde: Number(r.numero_desde),
          hasta: Number(r.numero_hasta),
          vigenteHasta: deFecha(r.vigente_hasta),
          estado: r.estado,
        }
      : null;
  }

  async rangosConPrefijo(prefijo: string, excluirId?: string): Promise<Rango[]> {
    const filas = await this.tx.consecutivo.findMany({
      where: { prefijo, ...(excluirId ? { id: { not: excluirId } } : {}) },
      select: { rango_desde: true, rango_hasta: true },
    });
    return filas.map((c) => ({ desde: Number(c.rango_desde), hasta: Number(c.rango_hasta) }));
  }

  contarActivosMismoAlcance(tipo: TipoDocumento, alcance: Alcance, excluirId?: string): Promise<number> {
    return this.tx.consecutivo.count({
      where: { tipo_documento: tipo, estado: 'ACTIVO', ...filtroAlcance(alcance), ...(excluirId ? { id: { not: excluirId } } : {}) },
    });
  }

  async buscarTerminal(id: string) {
    const t = await this.tx.terminal.findUnique({ where: { id }, select: { id: true, codigo: true, sucursal_id: true, estado: true } });
    return t ? { id: t.id, codigo: t.codigo, sucursalId: t.sucursal_id, activa: t.estado === 'ACTIVO' } : null;
  }

  async buscarSucursal(id: string) {
    const s = await this.tx.sucursal.findUnique({ where: { id }, select: { id: true, estado: true } });
    return s ? { id: s.id, activa: s.estado === 'ACTIVO' } : null;
  }

  async crearConsecutivo(d: DatosConsecutivo): Promise<{ id: string }> {
    return this.tx.consecutivo.create({
      data: {
        tipo_documento: d.tipoDocumento,
        prefijo: d.prefijo,
        resolucion_id: d.resolucionId,
        sucursal_id: d.sucursalId,
        terminal_id: d.terminalId,
        rango_desde: BigInt(d.desde),
        rango_hasta: BigInt(d.hasta),
        siguiente: BigInt(d.siguiente),
      },
      select: { id: true },
    });
  }

  async buscarConsecutivo(id: string) {
    const c = await this.tx.consecutivo.findUnique({ where: { id }, select: { id: true, tipo_documento: true, prefijo: true, estado: true, terminal_id: true, sucursal_id: true } });
    return c
      ? { id: c.id, tipoDocumento: c.tipo_documento, prefijo: c.prefijo, estado: c.estado, alcance: { tipo: alcanceDe(c), sucursalId: c.sucursal_id, terminalId: c.terminal_id } }
      : null;
  }

  async cambiarEstadoResolucion(id: string, estado: EstadoRegistro): Promise<boolean> {
    return (await this.tx.resolucionFiscal.updateMany({ where: { id }, data: { estado } })).count === 1;
  }

  async cambiarEstadoConsecutivo(id: string, estado: EstadoRegistro): Promise<void> {
    await this.tx.consecutivo.update({ where: { id }, data: { estado } });
  }

  async candidatos(tipo: TipoDocumento): Promise<Candidato[]> {
    const filas = await this.tx.consecutivo.findMany({ where: { tipo_documento: tipo, estado: 'ACTIVO' }, select: { id: true, terminal_id: true, sucursal_id: true } });
    return filas.map((c) => ({ id: c.id, alcance: alcanceDe(c), terminalId: c.terminal_id, sucursalId: c.sucursal_id }));
  }

  async bloquearConsecutivo(id: string): Promise<(ConsecutivoBloqueado & { readonly id: string; readonly prefijo: string }) | null> {
    const filas = await this.tx.$queryRaw<
      {
        id: string;
        prefijo: string;
        rango_desde: bigint;
        rango_hasta: bigint;
        siguiente: bigint;
        estado: EstadoRegistro;
        alerta_85_emitida: boolean;
        vigente_desde: string | null;
        vigente_hasta: string | null;
        estado_resolucion: EstadoRegistro | null;
      }[]
    >`SELECT c."id"::text, c."prefijo", c."rango_desde", c."rango_hasta", c."siguiente", c."estado"::text AS "estado", c."alerta_85_emitida",
             r."vigente_desde"::text AS "vigente_desde", r."vigente_hasta"::text AS "vigente_hasta", r."estado"::text AS "estado_resolucion"
        FROM "public"."consecutivo" c
        LEFT JOIN "public"."resolucion_fiscal" r ON r."id" = c."resolucion_id"
       WHERE c."id" = ${id}::uuid
         FOR UPDATE OF c`;
    const f = filas[0];
    if (!f) return null;
    return {
      id: f.id,
      prefijo: f.prefijo,
      desde: Number(f.rango_desde),
      hasta: Number(f.rango_hasta),
      siguiente: Number(f.siguiente),
      estado: f.estado,
      alerta85Emitida: f.alerta_85_emitida,
      resolucion: f.vigente_desde && f.vigente_hasta && f.estado_resolucion ? { vigenteDesde: f.vigente_desde, vigenteHasta: f.vigente_hasta, estado: f.estado_resolucion } : null,
    };
  }

  async avanzar(id: string, marcarAlerta85: boolean): Promise<void> {
    await this.tx.consecutivo.update({
      where: { id },
      data: { siguiente: { increment: 1 }, ...(marcarAlerta85 ? { alerta_85_emitida: true } : {}) },
    });
  }
}

@Injectable()
export class PrismaUnidadTrabajoFiscal implements UnidadTrabajoFiscal {
  constructor(private readonly prisma: PrismaService) {}

  ejecutar<T>(claveBloqueo: string | null, fn: (repo: FiscalEscritura) => Promise<T>): Promise<T> {
    return this.prisma.cliente.$transaction(async (tx) => {
      if (claveBloqueo) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${claveBloqueo}))`;
      return fn(new PrismaFiscalEscritura(tx));
    });
  }
}