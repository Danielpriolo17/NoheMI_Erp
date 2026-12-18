'use client';

import { useCallback, useEffect, useState } from 'react';
import type { z } from 'zod';
import { api } from '@/lib/api';

export interface Recurso<T> {
  readonly datos: T | null;
  readonly error: string | null;
  readonly cargando: boolean;
  recargar(): Promise<void>;
}

/** GET tipado contra un contrato Zod, con recarga manual. `ruta` null = no consultar (sin permiso). */
export function useRecurso<S extends z.ZodType>(ruta: string | null, esquema: S): Recurso<z.infer<S>> {
  const [datos, setDatos] = useState<z.infer<S> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(ruta !== null);

  const recargar = useCallback(async () => {
    if (!ruta) return;
    setCargando(true);
    try {
      setDatos(await api(ruta, { esquema }));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No fue posible cargar la información');
    } finally {
      setCargando(false);
    }
  }, [ruta, esquema]);

  useEffect(() => {
    void recargar();
  }, [recargar]);

  return { datos, error, cargando, recargar };
}