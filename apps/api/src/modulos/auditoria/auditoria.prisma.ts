import { Injectable } from '@nestjs/common';
import type { Prisma } from '@nohemi/db';
import { PrismaService } from '../../infra/prisma/prisma.service';
import type { EventoAuditable, RegistroAuditoria } from './auditoria.puerto';

const json = (v: Record<string, unknown> | null | undefined): Prisma.InputJsonValue | undefined =>
  v ? (JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue) : undefined;

@Injectable()
export class AuditoriaPrisma implements RegistroAuditoria {
  constructor(private readonly prisma: PrismaService) {}

  async registrar(e: EventoAuditable): Promise<void> {
    await this.prisma.cliente.eventoAuditoria.create({
      data: {
        modulo: e.modulo,
        accion: e.accion,
        entidad: e.entidad,
        entidad_id: e.entidadId ?? null,
        documento: e.documento ?? null,
        valor_anterior: json(e.valorAnterior),
        valor_nuevo: json(e.valorNuevo),
        usuario_id: e.usuarioId ?? null,
        terminal_id: e.terminalId ?? null,
        ip: e.ip ?? null,
        aprobacion_id: e.aprobacionId ?? null,
      },
    });
  }

  async verificarCadena(): Promise<{ integra: boolean; primeraSecuenciaRota: string | null }> {
    const [fila] = await this.prisma.cliente.$queryRaw<{ rota: string | null }[]>`SELECT audit.verificar_cadena()::text AS rota`;
    const rota = fila?.rota ?? null;
    return { integra: rota === null, primeraSecuenciaRota: rota };
  }
}