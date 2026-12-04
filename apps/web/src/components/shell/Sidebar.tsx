'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@nohemi/ui';
import { INICIO, UTILIDADES, type EnlaceUtilidad } from '@/config/navegacion';
import { QUERY_ESCRITORIO, useMediaQuery } from '@/hooks/UseMediaQuery';
import { useModulosPermitidos } from '@/lib/sesion/modulos';

interface SidebarProps {
  abierto: boolean;
  onCerrar: () => void;
  onUtilidad: (id: EnlaceUtilidad['id']) => void;
}

const claseItem = (activo: boolean) =>
  cn(
    'relative flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] transition-colors',
    activo
      ? 'bg-nh-active font-medium text-nh-primary-bright'
      : 'text-nh-text hover:bg-white/5 hover:text-nh-strong',
  );

function ItemNav({ href, titulo, icono: Icono, activo }: { href: string; titulo: string; icono: LucideIcon; activo: boolean }) {
  return (
    <Link href={href} className={claseItem(activo)} aria-current={activo ? 'page' : undefined}>
      {activo && <span className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-nh-primary-bright" aria-hidden />}
      <Icono size={16} strokeWidth={1.75} aria-hidden className="shrink-0" />
      <span className="truncate">{titulo}</span>
    </Link>
  );
}

export function Sidebar({ abierto, onCerrar, onUtilidad }: SidebarProps) {
  const ruta = usePathname();
  const modulos = useModulosPermitidos();
  const esEscritorio = useMediaQuery(QUERY_ESCRITORIO, true);
  const oculto = !esEscritorio && !abierto;

  return (
    <>
      {abierto && !esEscritorio && (
        <div className="fixed inset-x-0 bottom-statusbar top-header z-30 bg-black/60 backdrop-blur-[1px]" onClick={onCerrar} aria-hidden />
      )}
      <nav
        id="nav-lateral"
        aria-label="Navegación principal"
        inert={oculto}
        className={cn(
          'fixed bottom-statusbar left-0 top-header z-40 flex w-sidebar flex-col border-r border-nh-border-shell bg-nh-sidebar',
          'transition-transform duration-200 ease-out xl:static xl:z-auto xl:translate-x-0',
          abierto ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex-1 overflow-y-auto px-2 py-3">
          <ItemNav href={INICIO.href} titulo={INICIO.titulo} icono={INICIO.icono} activo={ruta === '/'} />
          <p className="mb-1 mt-4 px-2.5 text-[11px] font-medium uppercase tracking-wider text-nh-muted">Módulos</p>
          <ul className="space-y-0.5">
            {modulos.map((m) => (
              <li key={m.slug}>
                <ItemNav
                  href={`/${m.slug}`}
                  titulo={m.titulo}
                  icono={m.icono}
                  activo={ruta === `/${m.slug}` || ruta.startsWith(`/${m.slug}/`)}
                />
              </li>
            ))}
          </ul>
        </div>
        <ul className="space-y-0.5 border-t border-nh-border-shell px-2 py-2">
          {UTILIDADES.map((u) => (
            <li key={u.id}>
              <button type="button" onClick={() => onUtilidad(u.id)} className={cn(claseItem(false), 'w-full')}>
                <u.icono size={16} strokeWidth={1.75} aria-hidden className="shrink-0" />
                <span className="truncate">{u.titulo}</span>
              </button>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}