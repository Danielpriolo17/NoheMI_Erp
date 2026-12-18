'use client';

import { Clock } from 'lucide-react';

/** Aviso flotante en los últimos segundos antes del cierre por inactividad. */
export function AvisoInactividad({ restante }: { restante: number | null }) {
  if (restante === null) return null;
  return (
    <div
      role="alert"
      className="fixed bottom-10 left-1/2 z-80 flex -translate-x-1/2 items-center gap-3 rounded-md border border-nh-warning/50 bg-nh-surface px-4 py-3 text-[13px] text-nh-text shadow-2xl shadow-black/50"
    >
      <Clock size={16} className="text-nh-warning" aria-hidden />
      <span>
        Por inactividad, la sesión se cerrará en <strong className="tabular-nums text-nh-warning">{restante} s</strong>. Mueva el mouse
        o presione una tecla para continuar.
      </span>
    </div>
  );
}