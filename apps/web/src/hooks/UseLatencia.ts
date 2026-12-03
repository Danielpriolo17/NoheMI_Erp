'use client';

import { useEffect, useState } from 'react';

export type Latencia = { estado: 'midiendo' } | { estado: 'ok'; ms: number } | { estado: 'error' };

/**
 * Mide la latencia de ida y vuelta al backend cada `intervaloMs`.
 * En el Hito 1.3 este endpoint pasa a la API NestJS e incluye la latencia de PostgreSQL.
 */
export function useLatencia(url = '/api/v1/salud', intervaloMs = 15000): Latencia {
  const [latencia, setLatencia] = useState<Latencia>({ estado: 'midiendo' });

  useEffect(() => {
    let vigente = true;
    const medir = async () => {
      const inicio = performance.now();
      try {
        const r = await fetch(url, { cache: 'no-store' });
        if (!r.ok) throw new Error(String(r.status));
        if (vigente) setLatencia({ estado: 'ok', ms: Math.round(performance.now() - inicio) });
      } catch {
        if (vigente) setLatencia({ estado: 'error' });
      }
    };
    void medir();
    const id = window.setInterval(() => void medir(), intervaloMs);
    return () => {
      vigente = false;
      window.clearInterval(id);
    };
  }, [url, intervaloMs]);

  return latencia;
}