'use client';

import { useCallback, useSyncExternalStore } from 'react';

/** Evalúa una media query en el cliente (en SSR devuelve `valorServidor`). */
export function useMediaQuery(query: string, valorServidor = false): boolean {
  const suscribir = useCallback(
    (cb: () => void) => {
      const mql = window.matchMedia(query);
      mql.addEventListener('change', cb);
      return () => mql.removeEventListener('change', cb);
    },
    [query],
  );
  return useSyncExternalStore(suscribir, () => window.matchMedia(query).matches, () => valorServidor);
}

/** Escritorio / Terminal POS (≥1280 px): sidebar fijo. */
export const QUERY_ESCRITORIO = '(min-width: 80rem)';