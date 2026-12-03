/** Evento para la bitácora inmutable (RF-30). La secuencia y los hashes los asigna PostgreSQL. */
export interface EventoAuditable {
  readonly modulo: string;
  readonly accion: string;
  readonly entidad: string;
  readonly entidadId?: string | null;
  readonly documento?: string | null;
  readonly valorAnterior?: Record<string, unknown> | null;
  readonly valorNuevo?: Record<string, unknown> | null;
  readonly usuarioId?: string | null;
  readonly terminalId?: string | null;
  readonly ip?: string | null;
  readonly aprobacionId?: string | null;
}

export interface RegistroAuditoria {
  registrar(evento: EventoAuditable): Promise<void>;
  verificarCadena(): Promise<{ integra: boolean; primeraSecuenciaRota: string | null }>;
}

export const AUDITORIA = Symbol('AUDITORIA');