'use client';

import type { ReactNode } from 'react';
import { StatusDot } from '@nohemi/ui';
import { LogoNohemi } from '@/components/shell/LogoNohemi';
import { useLatencia } from '@/hooks/UseLatencia';

/** Marco de las pantallas sin App Shell (login, cambio de clave). */
export function MarcoAcceso({ titulo, subtitulo, children }: { titulo: string; subtitulo: string; children: ReactNode }) {
  const latencia = useLatencia();
  const enLinea = latencia.estado === 'ok';
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-header items-center gap-2 bg-nh-header px-4 text-white">
        <LogoNohemi />
        <span className="text-[15px] font-semibold tracking-tight">NoheMI</span>
        <span className="text-[13px] text-white/50">· ERP + POS Ferretero</span>
      </header>
      <main className="flex flex-1 items-center justify-center p-4">
        <div className="w-full max-w-sm rounded-lg border border-nh-border bg-nh-surface p-6 shadow-2xl shadow-black/40 sm:p-8">
          <h1 className="text-lg font-semibold text-nh-strong">{titulo}</h1>
          <p className="mt-1 text-[13px] text-nh-muted">{subtitulo}</p>
          <div className="mt-6">{children}</div>
        </div>
      </main>
      <footer className="flex h-statusbar items-center gap-2 border-t border-nh-border-shell bg-nh-sidebar px-3 font-mono text-[12px] text-nh-muted">
        <StatusDot
          estado={latencia.estado === 'midiendo' ? 'inactivo' : enLinea ? 'ok' : 'error'}
          etiqueta={enLinea ? 'Servidor disponible' : 'Servidor no disponible'}
        />
        {latencia.estado === 'midiendo' ? 'Verificando servidor…' : enLinea ? `Servidor disponible · ${latencia.ms} ms` : 'Servidor no disponible'}
      </footer>
    </div>
  );
}