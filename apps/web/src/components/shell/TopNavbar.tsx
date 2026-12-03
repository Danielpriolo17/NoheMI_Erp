'use client';

import Link from 'next/link';
import { Bell, CircleHelp, Menu, Search, Settings } from 'lucide-react';
import { Badge, Kbd } from '@nohemi/ui';
import { useTelemetria } from '@/lib/telemetria';
import { LogoNohemi } from './LogoNohemi';
import { SessionControl } from './SessionControl';

interface TopNavbarProps {
  menuAbierto: boolean;
  onMenu: () => void;
  onBuscar: () => void;
  onAyuda: () => void;
  onConfiguracion: () => void;
}

interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  etiqueta: string; // Opcional: etiqueta?: string;
  insignia?: number;
  children: React.ReactNode;
}

export function IconButton({ etiqueta, insignia, children, ...props }: IconButtonProps) {
  return (
    <button aria-label={etiqueta} {...props}>
      {children}
      {insignia !== undefined && insignia > 0 && <Badge>{insignia}</Badge>}
    </button>
  );
}

export function TopNavbar({ menuAbierto, onMenu, onBuscar, onAyuda, onConfiguracion }: TopNavbarProps) {
  const { alertasPendientes } = useTelemetria();

  return (
    <header className="z-50 flex h-header items-center gap-1 border-b border-black/30 bg-nh-header px-2 text-white sm:gap-2 sm:px-3">
      <IconButton
        etiqueta={menuAbierto ? 'Cerrar menú' : 'Abrir menú'}
        className="xl:hidden"
        aria-expanded={menuAbierto}
        aria-controls="nav-lateral"
        onClick={onMenu}
      >
        <Menu size={18} strokeWidth={1.75} />
      </IconButton>

      <Link href="/" className="flex shrink-0 items-center gap-2 rounded-md px-1 py-1 xl:w-204px">
        <LogoNohemi />
        <span className="text-[15px] font-semibold tracking-tight">NoheMI</span>
        <Badge className="hidden xs:inline-flex">Beta</Badge>
      </Link>

      <div className="flex min-w-0 flex-1 justify-center px-2">
        <button
          type="button"
          onClick={onBuscar}
          className="hidden h-8 w-full max-w-xl items-center gap-2 rounded-md border border-white/10 bg-white/0.06 px-3 text-[13px] text-white/55 transition-colors hover:bg-white/10 md:flex"
        >
          <Search size={14} strokeWidth={1.75} aria-hidden />
          <span className="flex-1 truncate text-left">Buscar SKU, cliente, documento o comando…</span>
          <Kbd className="border-white/15 text-white/60">Ctrl K</Kbd>
          <Kbd className="border-white/15 text-white/60">F2</Kbd>
        </button>
      </div>

      <IconButton etiqueta="Buscar (F2)" className="md:hidden" onClick={onBuscar}>
        <Search size={17} strokeWidth={1.75} />
      </IconButton>
      <IconButton etiqueta="Ayuda (F1)" className="hidden sm:inline-flex" onClick={onAyuda}>
        <CircleHelp size={17} strokeWidth={1.75} />
      </IconButton>
      <IconButton etiqueta="Alertas antifraude" insignia={alertasPendientes}>
        <Bell size={17} strokeWidth={1.75} />
      </IconButton>
      <IconButton etiqueta="Configuración" className="hidden sm:inline-flex" onClick={onConfiguracion}>
        <Settings size={17} strokeWidth={1.75} />
      </IconButton>
      <SessionControl />
    </header>
  );
}