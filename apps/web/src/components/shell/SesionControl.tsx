'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, KeyRound, LogOut, Monitor, Smartphone, UserRound } from 'lucide-react';
import { Badge } from '@nohemi/ui';
import { useSesion, useSesionActiva } from '@/lib/sesion/SesionProvider';

/** Control de sesión de alto contraste: usuario, roles, terminal y salida segura. */
export function SessionControl() {
  const s = useSesionActiva();
  const { cerrar } = useSesion();
  const [abierto, setAbierto] = useState(false);
  const [saliendo, setSaliendo] = useState(false);
  const idMenu = useId();
  const raiz = useRef<HTMLDivElement>(null);
  const rolPrincipal = s.roles[0] ?? '';

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: PointerEvent) => {
      if (!raiz.current?.contains(e.target as Node)) setAbierto(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAbierto(false);
    };
    window.addEventListener('pointerdown', fuera);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointerdown', fuera);
      window.removeEventListener('keydown', esc);
    };
  }, [abierto]);

  const salir = async () => {
    setSaliendo(true);
    await cerrar('salida');
  };

  return (
    <div ref={raiz} className="relative ml-1 shrink-0">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={abierto}
        aria-controls={idMenu}
        onClick={() => setAbierto((v) => !v)}
        className="inline-flex h-8 items-center gap-2 rounded-md bg-white px-2.5 text-[13px] font-semibold text-nh-header transition-colors hover:bg-white/90"
      >
        <UserRound size={16} strokeWidth={2} aria-hidden />
        <span className="hidden max-w-36 truncate sm:inline">{s.usuario.nombre}</span>
        <span className="hidden font-normal text-nh-header/60 lg:inline">· {rolPrincipal}</span>
        <ChevronDown size={14} aria-hidden className={abierto ? 'rotate-180 transition-transform' : 'transition-transform'} />
      </button>

      {abierto && (
        <div
          id={idMenu}
          role="menu"
          aria-label="Sesión"
          className="absolute right-0 top-10 z-70 w-72 overflow-hidden rounded-md border border-nh-border bg-nh-surface text-nh-text shadow-2xl shadow-black/50"
        >
          <div className="border-b border-nh-border px-4 py-3">
            <p className="truncate text-sm font-semibold text-nh-strong">{s.usuario.nombre}</p>
            <p className="font-mono text-[12px] text-nh-muted">@{s.usuario.username}</p>
            <div className="mt-2 flex flex-wrap gap-1">
              {s.roles.map((r) => (
                <Badge key={r} tono="neutro">{r}</Badge>
              ))}
              {s.usuario.esSupervisor && <Badge tono="primario">Supervisor</Badge>}
            </div>
            <p className="mt-2 flex items-center gap-1.5 text-[12px] text-nh-muted">
              <Monitor size={12} aria-hidden /> {s.terminal ? `Terminal ${s.terminal.codigo}` : 'Sin terminal asignada'}
            </p>
          </div>
          <div className="p-1">
            <Link
              href="/cambiar-clave"
              role="menuitem"
              onClick={() => setAbierto(false)}
              className="flex h-9 items-center gap-2.5 rounded px-3 text-[13px] hover:bg-white/5 hover:text-nh-strong"
            >
              <KeyRound size={15} aria-hidden /> Cambiar contraseña
            </Link>
               {s.usuario.esSupervisor && (
                <Link
                  href="/pin-supervisor"
                  role="menuitem"
                  onClick={() => setAbierto(false)}
                  className="flex h-9 items-center gap-2.5 rounded px-3 text-[13px] hover:bg-white/5 hover:text-nh-strong"
                > <Smartphone size={15} aria-hidden /> PIN de supervisor
              </Link>
            )}
            <button
              type="button"
              role="menuitem"
              disabled={saliendo}
              onClick={() => void salir()}
              className="flex h-9 w-full items-center gap-2.5 rounded px-3 text-[13px] text-nh-danger hover:bg-nh-danger/10 disabled:opacity-50"
            >
              <LogOut size={15} aria-hidden /> {saliendo ? 'Cerrando sesión…' : 'Cerrar sesión'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}