import { Injectable } from '@nestjs/common';
import type { RegistroAprobacion } from '@nohemi/contracts';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import type { AprobacionRepositorio, CriterioConsumo, NuevaAprobacion } from '../aplicacion/puertos';

@Injectable()
export class PrismaAprobacionRepositorio implements AprobacionRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  async emitir(d: NuevaAprobacion): Promise<{ id: string }> {
    return this.prisma.cliente.aprobacionSupervisor.create({
      data: {
        codigo_accion: d.accion,
        recurso_tipo: d.recursoTipo,
        recurso_id: d.recursoId,
        contexto_hash: d.contextoHash,
        motivo: d.motivo,
        solicitante_id: d.solicitanteId,
        aprobador_id: d.aprobadorId,
        terminal_id: d.terminalId,
        emitida_en: d.emitidaEn,
        expira_en: d.expiraEn,
      },
      select: { id: true },
    });
  }

  async consumir(c: CriterioConsumo, ahora: Date): Promise<{ aprobadorId: string } | null> {
    // UPDATE … WHERE estado = 'EMITIDA' AND expira_en > ahora …: atómico frente a usos concurrentes
    const { count } = await this.prisma.cliente.aprobacionSupervisor.updateMany({
      where: {
        id: c.aprobacionId,
        estado: 'EMITIDA',
        expira_en: { gt: ahora },
        solicitante_id: c.solicitanteId,
        codigo_accion: c.accion,
        recurso_id: c.recursoId,
        contexto_hash: c.contextoHash,
      },
      data: { estado: 'CONSUMIDA', consumida_en: ahora },
    });
    if (count !== 1) return null;
    const a = await this.prisma.cliente.aprobacionSupervisor.findUniqueOrThrow({ where: { id: c.aprobacionId }, select: { aprobador_id: true } });
    return { aprobadorId: a.aprobador_id };
  }

  async listarRecientes(limite: number, ahora: Date): Promise<RegistroAprobacion[]> {
    const filas = await this.prisma.cliente.aprobacionSupervisor.findMany({
      orderBy: { emitida_en: 'desc' },
      take: limite,
      select: {
        id: true,
        codigo_accion: true,
        recurso_tipo: true,
        recurso_id: true,
        motivo: true,
        estado: true,
        emitida_en: true,
        expira_en: true,
        consumida_en: true,
        solicitante: { select: { username: true } },
        aprobador: { select: { username: true } },
        terminal: { select: { codigo: true } },
      },
    });
    return filas.map((f) => ({
      id: f.id,
      accion: f.codigo_accion,
      recurso: f.recurso_id ? `${f.recurso_tipo ?? 'recurso'} ${f.recurso_id}` : null,
      motivo: f.motivo,
      solicitante: f.solicitante.username,
      aprobador: f.aprobador.username,
      terminal: f.terminal?.codigo ?? null,
      // Una aprobación emitida que pasó su vigencia sin usarse se presenta como vencida
      estado: f.estado === 'EXPIRADA' || (f.estado === 'EMITIDA' && f.expira_en <= ahora) ? 'VENCIDA' : f.estado,
      emitidaEn: f.emitida_en.toISOString(),
      consumidaEn: f.consumida_en?.toISOString() ?? null,
    }));
  }
}