'use client';

import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { cn } from '../cn';

const ENFOCABLES = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

interface DialogoProps {
  titulo: ReactNode;
  descripcion?: ReactNode;
  icono?: ReactNode;
  /** Esc o clic fuera. Se ignora mientras `bloqueado` (p. ej. enviando). */
  onCerrar: () => void;
  bloqueado?: boolean;
  pie?: ReactNode;
  children: ReactNode;
  className?: string;
}

/**
 * Diálogo modal accesible: foco inicial en el elemento con `data-autofocus`, foco atrapado
 * (Tab/Shift+Tab), Esc para cerrar y foco restaurado al salir. Las teclas no escapan a los
 * atajos globales del App Shell.
 */
export function Dialogo({ titulo, descripcion, icono, onCerrar, bloqueado = false, pie, children, className }: DialogoProps) {
  const idTitulo = useId();
  const idDescripcion = useId();
  const panel = useRef<HTMLDivElement>(null);
  const cerrar = useRef(onCerrar);
  cerrar.current = onCerrar;
  // Se captura al renderizar: antes de que el autoFocus de un hijo mueva el foco
  const [previo] = useState(() => (typeof document === 'undefined' ? null : (document.activeElement as HTMLElement | null)));

  useEffect(() => {
    // Enfoca el campo marcado con data-autofocus (o el primero enfocable). Robusto ante el
    // doble montaje de StrictMode, que restaura el foco previo entre ambos montajes.
    if (!panel.current?.contains(document.activeElement)) {
      (panel.current?.querySelector<HTMLElement>('[data-autofocus]') ?? panel.current?.querySelector<HTMLElement>(ENFOCABLES))?.focus();
    }
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = overflow;
      previo?.focus?.();
    };
  }, [previo]);

  const onTecla = (e: KeyboardEvent<HTMLDivElement>) => {
    // Ningún atajo global (Alt+n, Ctrl+K, F-keys) actúa con el diálogo abierto
    e.stopPropagation();
    if (/^F\d{1,2}$/.test(e.key)) e.preventDefault();
    if (e.key === 'Escape') {
      e.preventDefault();
      if (!bloqueado) cerrar.current();
      return;
    }
    if (e.key !== 'Tab' || !panel.current) return;
    const nodos = [...panel.current.querySelectorAll<HTMLElement>(ENFOCABLES)].filter((n) => n.offsetParent !== null);
    if (nodos.length === 0) return;
    const primero = nodos[0] as HTMLElement;
    const ultimo = nodos[nodos.length - 1] as HTMLElement;
    if (e.shiftKey && document.activeElement === primero) {
      e.preventDefault();
      ultimo.focus();
    } else if (!e.shiftKey && document.activeElement === ultimo) {
      e.preventDefault();
      primero.focus();
    }
  };

  return (
    <div
      className="fixed inset-0 z-90 flex items-end justify-center bg-black/70 p-0 backdrop-blur-[1px] sm:items-center sm:p-4"
      onMouseDown={() => !bloqueado && cerrar.current()}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={idTitulo}
        aria-describedby={descripcion ? idDescripcion : undefined}
        onKeyDown={onTecla}
        onMouseDown={(e) => e.stopPropagation()}
        className={cn(
          'flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-lg border border-nh-border bg-nh-surface shadow-2xl shadow-black/60 sm:max-w-md sm:rounded-lg',
          className,
        )}
      >
        <header className="flex items-start gap-3 border-b border-nh-border px-5 py-4">
          {icono && <div className="flex size-9 shrink-0 items-center justify-center rounded-md bg-nh-active text-nh-primary-bright">{icono}</div>}
          <div className="min-w-0">
            <h2 id={idTitulo} className="text-[15px] font-semibold text-nh-strong">
              {titulo}
            </h2>
            {descripcion && (
              <p id={idDescripcion} className="mt-0.5 text-[13px] text-nh-muted">
                {descripcion}
              </p>
            )}
          </div>
        </header>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {pie && <footer className="flex items-center justify-end gap-2 border-t border-nh-border bg-nh-canvas/40 px-5 py-3">{pie}</footer>}
      </div>
    </div>
  );
}