'use client';

import { useMemo } from 'react';
import { MODULOS, type ModuloNav } from '@/config/navegacion';
import { useSesion } from './SesionProvider';

/** Un módulo es visible si el usuario tiene al menos un permiso sobre alguno de sus recursos. */
export function moduloPermitido(modulo: ModuloNav, permisos: Readonly<Record<string, unknown>>): boolean {
  return Object.keys(permisos).some((p) => modulo.recursos.includes(p.split(':')[0] ?? ''));
}

export function useModulosPermitidos(): readonly ModuloNav[] {
  const { sesion } = useSesion();
  return useMemo(
    () => (sesion.estado === 'autenticado' ? MODULOS.filter((m) => moduloPermitido(m, sesion.sesion.permisos)) : []),
    [sesion],
  );
}