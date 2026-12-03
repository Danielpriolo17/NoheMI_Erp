'use client';

import { Activity, Monitor, Printer, RefreshCw, Scale, Terminal } from 'lucide-react';
import { cn, Kbd, StatusDot } from '@nohemi/ui';
import { useConexion } from '@/hooks/UseConexion';
import { type Latencia, useLatencia } from '@/hooks/UseLatencia';
import { useTelemetria } from '@/lib/telemetria';

const ESTADO_PERIFERICO = { ok: 'OK', error: 'Error', no_configurada: 'N/C' } as const;

function textoLatencia(l: Latencia): { texto: string; clase: string } {
  if (l.estado === 'midiendo') return { texto: '…', clase: 'text-nh-muted' };
  if (l.estado === 'error') return { texto: 'sin respuesta', clase: 'text-nh-danger' };
  return {
    texto: `${l.ms} ms`,
    clase: l.ms < 150 ? 'text-nh-success' : l.ms < 500 ? 'text-nh-warning' : 'text-nh-danger',
  };
}

const Separador = () => <span className="h-3 w-px bg-nh-border-shell" aria-hidden />;

export function StatusBar({ onAtajos }: { onAtajos: () => void }) {
  const enLinea = useConexion();
  const latencia = textoLatencia(useLatencia());
  const t = useTelemetria();

  return (
    <footer
      role="status"
      aria-live="polite"
      className="z-50 flex h-statusbar items-center gap-3 overflow-hidden border-t border-nh-border-shell bg-nh-sidebar px-3 font-mono text-[12px] text-nh-muted"
    >
      <span className="flex shrink-0 items-center gap-1.5">
        <StatusDot estado={enLinea ? 'ok' : 'alerta'} pulso={!enLinea} etiqueta={enLinea ? 'En línea' : 'Sin conexión'} />
        <span className={enLinea ? 'text-nh-success' : 'text-nh-warning'}>{enLinea ? 'Online' : 'Modo Contingencia Offline'}</span>
      </span>
      <Separador />
      <span className="hidden items-center gap-1.5 sm:flex" title="Transacciones locales pendientes por sincronizar">
        <RefreshCw size={12} aria-hidden />
        Cola <span className={cn('tabular-nums', t.colaSincronizacion > 0 ? 'text-nh-warning' : 'text-nh-text')}>{t.colaSincronizacion}</span>
      </span>
      <span className="hidden items-center gap-1.5 md:flex">
        <Monitor size={12} aria-hidden />
        {t.terminal ?? 'Terminal no registrada'}
      </span>
      <span className="hidden items-center gap-1.5 lg:flex">
        <Printer size={12} aria-hidden /> {ESTADO_PERIFERICO[t.perifericos.impresora]}
        <Scale size={12} aria-hidden className="ml-2" /> {ESTADO_PERIFERICO[t.perifericos.bascula]}
      </span>
      <span className="ml-auto flex shrink-0 items-center gap-1.5" title="Latencia de ida y vuelta al servidor">
        <Activity size={12} aria-hidden />
        API <span className={cn('tabular-nums', latencia.clase)}>{latencia.texto}</span>
      </span>
      <Separador />
      <button type="button" onClick={onAtajos} className="hidden shrink-0 items-center gap-1.5 hover:text-nh-text sm:flex">
        <Terminal size={12} aria-hidden /> Atajos <Kbd>F1</Kbd>
      </button>
    </footer>
  );
}