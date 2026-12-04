'use client';

import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import type { EnlaceUtilidad } from '@/config/navegacion';
import { useAtajos, type MapaAtajos } from '@/hooks/UseAtajos';
import { useModulosPermitidos } from '@/lib/sesion/modulos';
import { CommandPalette, type ModoPaleta } from './CommandPalette';
import { Sidebar } from './Sidebar';
import { StatusBar } from './StatusBar';
import { TopNavbar } from './TopNavbar';

/**
 * App Shell: header fijo 48 px · sidebar 220 px (drawer < 1280 px) ·
 * lienzo con scroll propio · barra de telemetría 28 px.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const ruta = usePathname();
  const modulos = useModulosPermitidos();
  const [menuAbierto, setMenuAbierto] = useState(false);
  const [paleta, setPaleta] = useState<ModoPaleta | null>(null);

  // Cierra el drawer al navegar (tableta / móvil)
  const [rutaPrevia, setRutaPrevia] = useState(ruta);
  if (ruta !== rutaPrevia) {
    setRutaPrevia(ruta);
    setMenuAbierto(false);
  }

  // Bloquea el scroll del documento cuando hay un overlay abierto
  useEffect(() => {
    document.body.style.overflow = menuAbierto || paleta ? 'hidden' : '';
  }, [menuAbierto, paleta]);

  const cerrarPaleta = useCallback(() => setPaleta(null), []);

  const onUtilidad = useCallback(
    (id: EnlaceUtilidad['id']) => {
      if (id === 'configuracion') router.push('/seguridad');
      else setPaleta('atajos');
    },
    [router],
  );

  const atajos = useMemo<MapaAtajos>(() => {
    const mapa: Record<string, () => void> = {
      'ctrl+k': () => setPaleta('comandos'),
      f2: () => setPaleta('comandos'),
      f1: () => setPaleta('atajos'),
      escape: () => {
        setPaleta(null);
        setMenuAbierto(false);
      },
    };
    for (const m of modulos) mapa[`alt+${m.numero}`] = () => router.push(`/${m.slug}`);
    return mapa;
  }, [modulos, router]);
  useAtajos(atajos, paleta === null);

  return (
    <div className="grid h-dvh grid-cols-[minmax(0,1fr)] grid-rows-[var(--spacing-header)_minmax(0,1fr)_var(--spacing-statusbar)] overflow-hidden">
      <a
        href="#contenido"
        className="sr-only z-70 rounded-md bg-nh-primary px-3 py-2 text-sm text-white focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
      >
        Saltar al contenido
      </a>

      <TopNavbar
        menuAbierto={menuAbierto}
        onMenu={() => setMenuAbierto((v) => !v)}
        onBuscar={() => setPaleta('comandos')}
        onAyuda={() => setPaleta('atajos')}
        onConfiguracion={() => router.push('/seguridad')}
      />

      <div className="flex min-h-0">
        <Sidebar abierto={menuAbierto} onCerrar={() => setMenuAbierto(false)} onUtilidad={onUtilidad} />
        <main id="contenido" tabIndex={-1} className="min-w-0 flex-1 overflow-y-auto p-4 outline-none sm:p-6 xl:p-8">
          {children}
        </main>
      </div>

      <StatusBar onAtajos={() => setPaleta('atajos')} />

      {paleta && <CommandPalette key={paleta} modo={paleta} onCerrar={cerrarPaleta} />}
    </div>
  );
}