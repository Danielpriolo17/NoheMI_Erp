'use client';

import { useSyncExternalStore } from 'react';

/**
 * Estado operativo de la terminal que alimenta la barra de estado.
 * Lo actualizan los módulos que lo producen: sesión/terminal (Hito 1.3),
 * cola offline e impresora/báscula (Hito 3), alertas antifraude (Hito 4).
 */
export interface Telemetria {
  readonly terminal: string | null;
  readonly colaSincronizacion: number;
  readonly alertasPendientes: number;
  readonly perifericos: { readonly impresora: 'ok' | 'error' | 'no_configurada'; readonly bascula: 'ok' | 'error' | 'no_configurada' };
}

let estado: Telemetria = {
  terminal: null,
  colaSincronizacion: 0,
  alertasPendientes: 0,
  perifericos: { impresora: 'no_configurada', bascula: 'no_configurada' },
};
const oyentes = new Set<() => void>();

export function actualizarTelemetria(cambio: Partial<Telemetria>): void {
  estado = { ...estado, ...cambio };
  oyentes.forEach((o) => o());
}

const suscribir = (cb: () => void) => {
  oyentes.add(cb);
  return () => oyentes.delete(cb);
};

export function useTelemetria(): Telemetria {
  return useSyncExternalStore(suscribir, () => estado, () => estado);
}