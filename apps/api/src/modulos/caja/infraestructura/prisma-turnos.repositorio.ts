import { Injectable } from '@nestjs/common';
import type { TurnoCaja } from '@nohemi/contracts';
import { type DomainError, type Result, err, ok } from '@nohemi/domain-core';
import { traducirErrorBaseDatos } from '../../../comun/errores/errores-base-datos';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import type { NuevoTurno, TurnosRepositorio } from '../aplicacion/puertos';
import type { TerminalCaja, TurnoVigente } from '../dominios/turnos';

const SELECCION = {
  id: true,
  estado: true,
  base_inicial: true,
  observaciones: true,
  abierto_en: true,
  terminal: { select: { id: true, codigo: true, nombre: true } },
  sucursal: { select: { id: true, nombre: true } },
  cajero: { select: { id: true, nombre_completo: true } },
  base_entregada_por: { select: { id: true, nombre_completo: true } },
} as const;

type FilaTurno = {
  id: string;
  estado: TurnoCaja['estado'];
  base_inicial: { toFixed(n: number): string };
  observaciones: string | null;
  abierto_en: Date;
  terminal: { id: string; codigo: string; nombre: string };
  sucursal: { id: string; nombre: string };
  cajero: { id: string; nombre_completo: string };
  base_entregada_por: { id: string; nombre_completo: string };
};

const aVista = (t: FilaTurno): TurnoCaja => ({
  id: t.id,
  estado: t.estado,
  terminal: t.terminal,
  sucursal: t.sucursal,
  cajero: { id: t.cajero.id, nombre: t.cajero.nombre_completo },
  baseInicial: t.base_inicial.toFixed(2),
  baseEntregadaPor: { id: t.base_entregada_por.id, nombre: t.base_entregada_por.nombre_completo },
  observaciones: t.observaciones,
  abiertoEn: t.abierto_en.toISOString(),
});

@Injectable()
export class PrismaTurnosRepositorio implements TurnosRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  async terminal(id: string): Promise<TerminalCaja | null> {
    const t = await this.prisma.cliente.terminal.findUnique({ where: { id }, include: { sucursal: { select: { nombre: true } } } });
    return t ? { id: t.id, codigo: t.codigo, nombre: t.nombre, tipo: t.tipo, activa: t.estado === 'ACTIVO', sucursalId: t.sucursal_id, sucursal: t.sucursal.nombre } : null;
  }

  async turnoDeTerminal(terminalId: string): Promise<TurnoCaja | null> {
    const t = await this.prisma.cliente.turnoCaja.findUnique({ where: { terminal_abierto_id: terminalId }, select: SELECCION });
    return t ? aVista(t) : null;
  }

  async turnoDeCajero(usuarioId: string): Promise<TurnoVigente | null> {
    const t = await this.prisma.cliente.turnoCaja.findUnique({
      where: { cajero_abierto_id: usuarioId },
      select: { id: true, cajero_id: true, abierto_en: true, terminal: { select: { codigo: true } } },
    });
    return t ? { id: t.id, cajeroId: t.cajero_id, terminalCodigo: t.terminal.codigo, abiertoEn: t.abierto_en } : null;
  }

  async parametros(): Promise<{ baseSugerida: unknown; baseMaxima: unknown }> {
    const filas = await this.prisma.cliente.parametroSistema.findMany({ where: { clave: { in: ['caja.base_inicial_sugerida', 'caja.base_inicial_maxima'] } } });
    const v = (clave: string) => filas.find((f) => f.clave === clave)?.valor;
    return { baseSugerida: v('caja.base_inicial_sugerida'), baseMaxima: v('caja.base_inicial_maxima') };
  }

  async abrir(t: NuevoTurno): Promise<Result<TurnoCaja, DomainError>> {
    try {
      const creado = await this.prisma.cliente.turnoCaja.create({
        data: {
          terminal_id: t.terminalId,
          sucursal_id: t.sucursalId,
          cajero_id: t.cajeroId,
          base_inicial: t.baseInicial,
          base_entregada_por_id: t.baseEntregadaPorId,
          aprobacion_base_id: t.aprobacionId,
          observaciones: t.observaciones,
          // Mientras no se cierra, estas columnas únicas impiden un segundo turno por terminal o cajero
          terminal_abierto_id: t.terminalId,
          cajero_abierto_id: t.cajeroId,
        },
        select: SELECCION,
      });
      return ok(aVista(creado));
    } catch (e) {
      const traducido = traducirErrorBaseDatos(e);
      if (traducido) return err(traducido);
      throw e;
    }
  }
}