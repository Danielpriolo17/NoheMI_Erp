'use client';

import { useEffect, useRef, useState } from 'react';

const EVENTOS = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;

interface OpcionesInactividad {
  /** Segundos sin actividad antes de cerrar la sesión (los define la terminal: 3–5 min en POS). */
  segundos: number;
  onExpira: () => void;
  /** Mantiene viva la sesión en el servidor mientras el usuario trabaja sin llamar a la API. */
  onLatido: () => void;
}

/**
 * RF-01 · Cierre automático por inactividad. Devuelve los segundos restantes durante
 * la ventana de aviso (o null fuera de ella).
 */
export function useInactividad({ segundos, onExpira, onLatido }: OpcionesInactividad): number | null {
  const ultimaActividad = useRef(Date.now());
  const ultimoLatido = useRef(Date.now());
  const callbacks = useRef({ onExpira, onLatido });
  callbacks.current = { onExpira, onLatido };
  const [restante, setRestante] = useState<number | null>(null);

  useEffect(() => {
    const aviso = Math.min(30, Math.floor(segundos / 4));
    const registrar = () => {
      ultimaActividad.current = Date.now();
    };
    EVENTOS.forEach((e) => window.addEventListener(e, registrar, { passive: true }));

    const id = window.setInterval(() => {
      const ahora = Date.now();
      const inactivo = (ahora - ultimaActividad.current) / 1000;
      if (inactivo >= segundos) {
        window.clearInterval(id);
        callbacks.current.onExpira();
        return;
      }
      setRestante(inactivo >= segundos - aviso ? Math.ceil(segundos - inactivo) : null);
      // Latido a mitad del TTL si hubo actividad desde el último
      if (ultimaActividad.current > ultimoLatido.current && ahora - ultimoLatido.current >= (segundos * 1000) / 2) {
        ultimoLatido.current = ahora;
        callbacks.current.onLatido();
      }
    }, 1000);

    return () => {
      window.clearInterval(id);
      EVENTOS.forEach((e) => window.removeEventListener(e, registrar));
    };
  }, [segundos]);

  return restante;
}