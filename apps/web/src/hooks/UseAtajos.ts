'use client';

import { useEffect, useRef } from 'react';
import { comboDesdeEvento, enCampoEditable, esComboGlobal } from '@/lib/atajos';

export type MapaAtajos = Readonly<Record<string, (e: KeyboardEvent) => void>>;

/**
 * Registra atajos globales. Las F1–F12 y combinaciones con Ctrl/Alt funcionan
 * incluso dentro de inputs (lector de código de barras + teclado en caja).
 * Se hace preventDefault para que F1/F5 no abran la ayuda ni recarguen el navegador.
 */
export function useAtajos(mapa: MapaAtajos, activo = true): void {
  const ref = useRef(mapa);
  ref.current = mapa;

  useEffect(() => {
    if (!activo) return;
    const manejar = (e: KeyboardEvent) => {
      if (e.isComposing || e.repeat) return;
      const combo = comboDesdeEvento(e);
      const accion = ref.current[combo];
      if (!accion) return;
      if (enCampoEditable(e.target) && !esComboGlobal(combo)) return;
      e.preventDefault();
      accion(e);
    };
    window.addEventListener('keydown', manejar);
    return () => window.removeEventListener('keydown', manejar);
  }, [activo]);
}