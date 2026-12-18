'use client';

import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { type AlcancePermiso, type LoginSolicitud, SesionRespuesta } from '@nohemi/contracts';
import { EVENTO_SESION, ErrorApi, api } from '@/lib/api';
import { actualizarTelemetria } from '@/lib/telemetria';

export type MotivoSalida = 'inactividad' | 'expirada' | 'salida' | 'clave_cambiada';

export type EstadoSesion =
  | { readonly estado: 'cargando' }
  | { readonly estado: 'anonimo'; readonly motivo?: MotivoSalida }
  | { readonly estado: 'autenticado'; readonly sesion: SesionRespuesta };

interface ContextoSesion {
  readonly sesion: EstadoSesion;
  iniciar(datos: LoginSolicitud): Promise<SesionRespuesta>;
  cerrar(motivo?: MotivoSalida): Promise<void>;
  /** Consulta /auth/sesion: renueva la inactividad en el servidor y recarga permisos. */
  refrescar(): Promise<void>;
  marcarAnonimo(motivo: MotivoSalida): void;
  tienePermiso(codigo: string): boolean;
  /** Alcance del permiso (PROPIO, SUCURSAL o GLOBAL); null si no lo tiene. */
  alcance(codigo: string): AlcancePermiso | null;
  /** Capacidad de campo (campo:ver_costos…): qué datos sensibles puede ver. */
  tieneCapacidad(codigo: string): boolean;
  /** Id del usuario autenticado (null si no hay sesión). */
  usuarioId: string | null;
}

const Contexto = createContext<ContextoSesion | null>(null);

/** Estado de sesión de toda la aplicación (la fuente de verdad sigue siendo el servidor). */
export function SesionProvider({ children }: { children: ReactNode }) {
  const [sesion, setSesion] = useState<EstadoSesion>({ estado: 'cargando' });

  const refrescar = useCallback(async () => {
    try {
      const s = await api('/auth/sesion', { esquema: SesionRespuesta });
      setSesion({ estado: 'autenticado', sesion: s });
    } catch (e) {
      if (e instanceof ErrorApi && e.estado === 401) setSesion((prev) => (prev.estado === 'anonimo' ? prev : { estado: 'anonimo' }));
      else throw e;
    }
  }, []);

  useEffect(() => {
    refrescar().catch(() => setSesion({ estado: 'anonimo', motivo: 'expirada' }));
  }, [refrescar]);

  // Cualquier 401 / cambio de clave detectado por el cliente HTTP actualiza el estado
  useEffect(() => {
    const manejar = (e: Event) => {
      const codigo = (e as CustomEvent<string>).detail;
      if (codigo === 'NO_AUTENTICADO') setSesion({ estado: 'anonimo', motivo: 'expirada' });
      else void refrescar();
    };
    window.addEventListener(EVENTO_SESION, manejar);
    return () => window.removeEventListener(EVENTO_SESION, manejar);
  }, [refrescar]);

  useEffect(() => {
    actualizarTelemetria({ terminal: sesion.estado === 'autenticado' ? (sesion.sesion.terminal?.codigo ?? null) : null });
  }, [sesion]);

  const iniciar = useCallback(async (datos: LoginSolicitud) => {
    const s = await api('/auth/login', { metodo: 'POST', cuerpo: datos, esquema: SesionRespuesta });
    setSesion({ estado: 'autenticado', sesion: s });
    return s;
  }, []);

  const cerrar = useCallback(async (motivo: MotivoSalida = 'salida') => {
    try {
      await api('/auth/logout', { metodo: 'POST' });
    } catch {
      // La sesión pudo expirar ya en el servidor: el resultado para el usuario es el mismo
    }
    setSesion({ estado: 'anonimo', motivo });
  }, []);

  const marcarAnonimo = useCallback((motivo: MotivoSalida) => setSesion({ estado: 'anonimo', motivo }), []);

  const valor = useMemo<ContextoSesion>(
    () => ({
      sesion,
      iniciar,
      cerrar,
      refrescar,
      marcarAnonimo,
      tienePermiso: (codigo) => sesion.estado === 'autenticado' && codigo in sesion.sesion.permisos,
      alcance: (codigo) => (sesion.estado === 'autenticado' ? (sesion.sesion.permisos[codigo] ?? null) : null),
      tieneCapacidad: (codigo) => sesion.estado === 'autenticado' && sesion.sesion.capacidades.includes(codigo),
      usuarioId: sesion.estado === 'autenticado' ? sesion.sesion.usuario.id : null,
    }),
    [sesion, iniciar, cerrar, refrescar, marcarAnonimo],
  );

  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

export function useSesion(): ContextoSesion {
  const c = useContext(Contexto);
  if (!c) throw new Error('useSesion debe usarse dentro de <SesionProvider>');
  return c;
}

/** Datos de la sesión autenticada (solo dentro de rutas protegidas). */
export function useSesionActiva(): SesionRespuesta {
  const { sesion } = useSesion();
  if (sesion.estado !== 'autenticado') throw new Error('useSesionActiva requiere una sesión autenticada');
  return sesion.sesion;
}