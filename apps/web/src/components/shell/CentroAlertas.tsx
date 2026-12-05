'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertOctagon, AlertTriangle, Bell, CheckCircle2 } from 'lucide-react';
import { ListaAlertasFiscales } from '@nohemi/contracts';
import { IconButton } from '@nohemi/ui';
import { useRecurso } from '@/hooks/useRecurso';
import { EVENTO_ALERTAS } from '@/lib/alertas/eventos';
import { useSesion } from '@/lib/sesion/SesionProvider';
import { useTelemetria } from '@/lib/telemetria';

/** Cada cuánto se reconsultan las alertas fiscales (además de al volver a la pestaña). */
const REFRESCO_MS = 5 * 60_000;

/** Campana del header: alertas fiscales preventivas (RF-03) y antifraude (RF-31). */
export function CentroAlertas() {
  const { tienePermiso } = useSesion();
  const { alertasPendientes } = useTelemetria();
  const fiscales = useRecurso(tienePermiso('fiscal:leer') ? '/fiscal/alertas' : null, ListaAlertasFiscales);
  const [abierto, setAbierto] = useState(false);
  const idPanel = useId();
  const raiz = useRef<HTMLDivElement>(null);
  const { recargar } = fiscales;

  useEffect(() => {
    const id = window.setInterval(() => void recargar(), REFRESCO_MS);
    const alVolver = () => document.visibilityState === 'visible' && void recargar();
    const alCambiar = () => void recargar();
    document.addEventListener('visibilitychange', alVolver);
    window.addEventListener(EVENTO_ALERTAS, alCambiar);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', alVolver);
      window.removeEventListener(EVENTO_ALERTAS, alCambiar);
    };
  }, [recargar]);

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: PointerEvent) => !raiz.current?.contains(e.target as Node) && setAbierto(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setAbierto(false);
    window.addEventListener('pointerdown', fuera);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointerdown', fuera);
      window.removeEventListener('keydown', esc);
    };
  }, [abierto]);

  const alertas = fiscales.datos?.elementos ?? [];
  const total = alertas.length + alertasPendientes;

  return (
    <div ref={raiz} className="relative">
      <IconButton etiqueta="Alertas" insignia={total} aria-expanded={abierto} aria-controls={idPanel} onClick={() => setAbierto((v) => !v)}>
        <Bell size={17} strokeWidth={1.75} />
      </IconButton>
      {abierto && (
        <div
          id={idPanel}
          role="region"
          aria-label="Alertas"
          className="absolute right-0 top-10 z-70 w-[min(22rem,calc(100vw-1rem))] overflow-hidden rounded-md border border-nh-border bg-nh-surface text-nh-text shadow-2xl shadow-black/50"
        >
          <p className="border-b border-nh-border px-4 py-2.5 text-[12px] font-semibold uppercase tracking-wider text-nh-muted">Alertas</p>
          <div className="max-h-80 overflow-y-auto">
            {total === 0 && (
              <p className="flex items-center gap-2 px-4 py-6 text-[13px] text-nh-muted">
                <CheckCircle2 size={15} className="text-nh-success" aria-hidden /> Sin alertas pendientes.
              </p>
            )}
            {alertas.map((a) => (
              <Link
                key={a.clave}
                href="/seguridad/fiscal"
                onClick={() => setAbierto(false)}
                className="flex gap-2.5 border-b border-nh-border px-4 py-2.5 last:border-0 hover:bg-white/5"
              >
                {a.severidad === 'CRITICA' ? (
                  <AlertOctagon size={15} className="mt-0.5 shrink-0 text-nh-danger" aria-hidden />
                ) : (
                  <AlertTriangle size={15} className="mt-0.5 shrink-0 text-nh-warning" aria-hidden />
                )}
                <span className="min-w-0">
                  <span className="block text-[13px] font-medium text-nh-strong">{a.titulo}</span>
                  <span className="block text-[12px] text-nh-muted">{a.detalle}</span>
                </span>
              </Link>
            ))}
            {alertasPendientes > 0 && (
              <p className="flex items-center gap-2 px-4 py-2.5 text-[13px]">
                <AlertOctagon size={15} className="text-nh-danger" aria-hidden /> {alertasPendientes} alertas antifraude por revisar
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}