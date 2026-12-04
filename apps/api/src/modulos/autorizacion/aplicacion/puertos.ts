import type { CodigoAccionSupervisada, RegistroAprobacion } from '@nohemi/contracts';

export interface Supervisor {
  readonly id: string;
  readonly username: string;
  readonly nombre: string;
  readonly activo: boolean;
  readonly esSupervisor: boolean;
  readonly passwordHash: string;
  readonly totpCifrado: Buffer | null;
  /** Permisos de acción de sus roles activos. */
  readonly permisos: readonly string[];
}

export interface SupervisorRepositorio {
  buscarPorUsername(username: string): Promise<Supervisor | null>;
  buscarPorId(id: string): Promise<Supervisor | null>;
  guardarSecretoTotp(usuarioId: string, cifrado: Buffer): Promise<void>;
}

export interface NuevaAprobacion {
  readonly accion: CodigoAccionSupervisada;
  readonly recursoTipo: string | null;
  readonly recursoId: string | null;
  readonly contextoHash: string;
  readonly motivo: string;
  readonly solicitanteId: string;
  readonly aprobadorId: string;
  readonly terminalId: string | null;
  readonly emitidaEn: Date;
  readonly expiraEn: Date;
}

export interface CriterioConsumo {
  readonly aprobacionId: string;
  readonly solicitanteId: string;
  readonly accion: CodigoAccionSupervisada;
  readonly recursoId: string | null;
  readonly contextoHash: string;
}

export interface AprobacionRepositorio {
  emitir(datos: NuevaAprobacion): Promise<{ id: string }>;
  /** Marca CONSUMIDA de forma atómica solo si coincide todo y sigue vigente. Devuelve el aprobador o null. */
  consumir(criterio: CriterioConsumo, ahora: Date): Promise<{ aprobadorId: string } | null>;
  listarRecientes(limite: number, ahora: Date): Promise<RegistroAprobacion[]>;
}

/** Cifrado autenticado de secretos en reposo; `contexto` ata el texto cifrado a su dueño. */
export interface CifradorSecretos {
  cifrar(plano: Buffer, contexto: string): Buffer;
  descifrar(cifrado: Buffer, contexto: string): Buffer;
}

/** Estado volátil del PIN dinámico (Redis): bloqueos, anti-repetición e inscripciones en curso. */
export interface EstadoPinAlmacen {
  /** Segundos que faltan del bloqueo, o null si no está bloqueado. */
  segundosBloqueo(usuarioId: string): Promise<number | null>;
  /** Cuenta un fallo; al llegar al máximo bloquea y devuelve `bloqueado: true`. */
  registrarFallo(usuarioId: string): Promise<{ fallos: number; bloqueado: boolean }>;
  limpiarFallos(usuarioId: string): Promise<void>;
  /** true si el paso TOTP no se había usado (y queda marcado); false si es una repetición. */
  marcarPasoUsado(usuarioId: string, paso: number): Promise<boolean>;
  guardarInscripcion(usuarioId: string, secretoBase32: string, segundos: number): Promise<void>;
  obtenerInscripcion(usuarioId: string): Promise<string | null>;
  eliminarInscripcion(usuarioId: string): Promise<void>;
}

export interface GeneradorQr {
  /** Data URL image/png del contenido. */
  generar(contenido: string): Promise<string>;
}

export const SUPERVISORES = Symbol('SUPERVISORES');
export const APROBACIONES = Symbol('APROBACIONES');
export const CIFRADOR = Symbol('CIFRADOR');
export const ESTADO_PIN = Symbol('ESTADO_PIN');
export const GENERADOR_QR = Symbol('GENERADOR_QR');