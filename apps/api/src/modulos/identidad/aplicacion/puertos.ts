import type { AlcancePermiso } from '@nohemi/contracts';
import type { EstadoCuenta, VentanaHoraria } from '../dominio/politica-acceso';
import type { SesionUsuario } from '../dominio/sesion';

export interface CredencialesUsuario extends EstadoCuenta {
  readonly id: string;
  readonly username: string;
  readonly nombre: string;
  readonly passwordHash: string;
  readonly esSupervisor: boolean;
  readonly debeCambiarClave: boolean;
}

export interface AutorizacionUsuario {
  readonly roles: readonly { readonly codigo: string; readonly ventanas: readonly VentanaHoraria[] }[];
  readonly asignaciones: readonly { readonly codigo: string; readonly alcance: AlcancePermiso; readonly tipo: 'ACCION' | 'CAMPO' }[];
  /** Vacío = acceso a todas las sucursales. */
  readonly sucursales: readonly string[];
}

export interface TerminalAcceso {
  readonly id: string;
  readonly codigo: string;
  readonly sucursalId: string;
  readonly inactividadMinutos: number;
  readonly activa: boolean;
}

export interface UsuarioRepositorio {
  buscarCredenciales(username: string): Promise<CredencialesUsuario | null>;
  guardarIntentoFallido(usuarioId: string, intentos: number, bloqueadoHasta: Date | null): Promise<void>;
  registrarAccesoExitoso(usuarioId: string, ahora: Date): Promise<void>;
  cargarAutorizacion(usuarioId: string): Promise<AutorizacionUsuario>;
  buscarTerminal(codigo: string): Promise<TerminalAcceso | null>;
}

export type DatosSesion = Omit<SesionUsuario, 'sesionId'>;

export interface AlmacenSesiones {
  crear(datos: DatosSesion): Promise<{ token: string; sesion: SesionUsuario }>;
  /** Devuelve la sesión y renueva su ventana de inactividad (expiración deslizante). */
  obtenerYRenovar(token: string): Promise<SesionUsuario | null>;
  revocar(token: string): Promise<void>;
  revocarTodasDelUsuario(usuarioId: string): Promise<number>;
}

export interface Hasher {
  verificar(hash: string, plano: string): Promise<boolean>;
  /** Iguala el tiempo de respuesta cuando el usuario no existe (anti-enumeración). */
  simularVerificacion(plano: string): Promise<void>;
}

export const USUARIOS = Symbol('USUARIOS');
export const SESIONES = Symbol('SESIONES');
export const HASHER = Symbol('HASHER');


// — Cambio de contraseña (Hito 1.3-B) —
export interface ClaveRepositorio {
  obtenerHashActual(usuarioId: string): Promise<{ username: string; passwordHash: string } | null>;
  guardarNuevaClave(usuarioId: string, passwordHash: string, ahora: Date): Promise<void>;
}

export interface GeneradorHash {
  generar(plano: string): Promise<string>;
}

export const CLAVES = Symbol('CLAVES');
export const GENERADOR_HASH = Symbol('GENERADOR_HASH');