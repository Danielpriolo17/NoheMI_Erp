import type { AlcancePermiso, SesionRespuesta } from '@nohemi/contracts';

/** Sesión autenticada (vive en Redis; el navegador solo tiene un token opaco). */
export interface SesionUsuario {
  /** sha256 del token — nunca el token en claro. */
  readonly sesionId: string;
  readonly usuarioId: string;
  readonly username: string;
  readonly nombre: string;
  readonly esSupervisor: boolean;
  readonly debeCambiarClave: boolean;
  readonly roles: readonly string[];
  readonly permisos: Readonly<Record<string, AlcancePermiso>>;
  readonly capacidades: readonly string[];
  readonly sucursales: readonly string[];
  readonly terminal: { readonly id: string; readonly codigo: string } | null;
  readonly inactividadSegundos: number;
  readonly creadaEn: string;
  readonly expiraAbsolutaEn: string;
}

const RANGO: Record<AlcancePermiso, number> = { PROPIO: 1, SUCURSAL: 2, GLOBAL: 3 };

/** Un permiso concedido por varios roles conserva el alcance más amplio. */
export function combinarPermisos(asignaciones: readonly { codigo: string; alcance: AlcancePermiso }[]): Record<string, AlcancePermiso> {
  const r: Record<string, AlcancePermiso> = {};
  for (const { codigo, alcance } of asignaciones) {
    const actual = r[codigo];
    if (!actual || RANGO[alcance] > RANGO[actual]) r[codigo] = alcance;
  }
  return r;
}

export const tienePermiso = (s: Pick<SesionUsuario, 'permisos'>, codigo: string): boolean => codigo in s.permisos;
export const tieneCapacidad = (s: Pick<SesionUsuario, 'capacidades'>, codigo: string): boolean => s.capacidades.includes(codigo);

export function vistaPublica(s: SesionUsuario): SesionRespuesta {
  return {
    usuario: { id: s.usuarioId, username: s.username, nombre: s.nombre, esSupervisor: s.esSupervisor, debeCambiarClave: s.debeCambiarClave },
    roles: [...s.roles],
    permisos: { ...s.permisos },
    capacidades: [...s.capacidades],
    sucursales: [...s.sucursales],
    terminal: s.terminal,
    inactividadSegundos: s.inactividadSegundos,
    expiraAbsolutaEn: s.expiraAbsolutaEn,
  };
}