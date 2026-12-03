'use client';

import { useSyncExternalStore } from 'react';

const suscribir = (cb: () => void) => {
  window.addEventListener('online', cb);
  window.addEventListener('offline', cb);
  return () => {
    window.removeEventListener('online', cb);
    window.removeEventListener('offline', cb);
  };
};

/** Estado de red del navegador (RNF-02). En SSR se asume en línea. */
export function useConexion(): boolean {
  return useSyncExternalStore(suscribir, () => navigator.onLine, () => true);
}