'use client';

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useRouter } from 'next/navigation';
import { CornerDownLeft, Keyboard, type LucideIcon, Search } from 'lucide-react';
import { cn, Kbd } from '@nohemi/ui';
import { INICIO } from '@/config/navegacion';
import { etiquetaCombo } from '@/lib/atajos';
import { useModulosPermitidos } from '@/lib/sesion/modulos';

export type ModoPaleta = 'comandos' | 'atajos';

interface Comando {
  id: string;
  grupo: 'Navegación' | 'Atajos de teclado';
  titulo: string;
  detalle?: string;
  atajo?: string;
  icono: LucideIcon;
  /** Sin acción = entrada informativa (lista de atajos). */
  ejecutar?: () => void;
}

const normalizar = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

const ATAJOS: readonly Omit<Comando, 'id' | 'grupo' | 'icono'>[] = [
  { titulo: 'Búsqueda global y comandos', atajo: 'ctrl+k' },
  { titulo: 'Búsqueda instantánea (SKU en Hito 2)', atajo: 'f2' },
  { titulo: 'Atajos de teclado', atajo: 'f1' },
  { titulo: 'Ir a un módulo', detalle: 'Alt + número de módulo (1–7)', atajo: 'alt+1' },
  { titulo: 'Cerrar diálogo o menú', atajo: 'escape' },
];

interface CommandPaletteProps {
  modo: ModoPaleta;
  onCerrar: () => void;
}

/** Paleta de comandos accesible (Ctrl+K / F2 / F1), 100 % operable con teclado. */
export function CommandPalette({ modo, onCerrar }: CommandPaletteProps) {
  const router = useRouter();
  const modulos = useModulosPermitidos();
  const [consulta, setConsulta] = useState('');
  const [activo, setActivo] = useState(0);
  const idLista = useId();
  const listaRef = useRef<HTMLUListElement>(null);

  // Restaura el foco al elemento previo al cerrar
  useEffect(() => {
    const previo = document.activeElement as HTMLElement | null;
    return () => previo?.focus?.();
  }, []);

  const comandos = useMemo<Comando[]>(() => {
    const ir = (href: string) => () => {
      router.push(href);
      onCerrar();
    };
    const navegacion: Comando[] = [
      { id: 'nav-inicio', grupo: 'Navegación', titulo: INICIO.titulo, icono: INICIO.icono, ejecutar: ir(INICIO.href) },
      ...modulos.map<Comando>((m) => ({
        id: `nav-${m.slug}`,
        grupo: 'Navegación',
        titulo: m.titulo,
        detalle: m.requerimientos,
        atajo: `alt+${m.numero}`,
        icono: m.icono,
        ejecutar: ir(`/${m.slug}`),
      })),
    ];
    const atajos: Comando[] = ATAJOS.map((a, i) => ({ ...a, id: `atajo-${i}`, grupo: 'Atajos de teclado', icono: Keyboard }));
    return modo === 'atajos' ? atajos : [...navegacion, ...atajos];
  }, [modo, modulos, onCerrar, router]);

  const filtrados = useMemo(() => {
    const q = normalizar(consulta.trim());
    return q ? comandos.filter((c) => normalizar(`${c.titulo} ${c.detalle ?? ''}`).includes(q)) : comandos;
  }, [comandos, consulta]);

  const ejecutables = filtrados.filter((c) => c.ejecutar);
  const indice = Math.min(activo, Math.max(ejecutables.length - 1, 0));
  const seleccionado = ejecutables[indice];

  useEffect(() => {
    if (!seleccionado) return;
    listaRef.current?.querySelector(`[data-id="${seleccionado.id}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [seleccionado]);

  const onTecla = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (ejecutables.length === 0) return;
      const delta = e.key === 'ArrowDown' ? 1 : -1;
      setActivo((indice + delta + ejecutables.length) % ejecutables.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      seleccionado?.ejecutar?.();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onCerrar();
    } else if (e.key === 'Tab') {
      e.preventDefault(); // el foco permanece en el diálogo
    }
  };

  const grupos = (['Navegación', 'Atajos de teclado'] as const)
    .map((g) => ({ grupo: g, items: filtrados.filter((c) => c.grupo === g) }))
    .filter((g) => g.items.length > 0);

  return (
    <div className="fixed inset-0 z-60 flex items-start justify-center bg-black/60 px-3 pt-[12vh]" onMouseDown={onCerrar}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={modo === 'atajos' ? 'Atajos de teclado' : 'Búsqueda global y comandos'}
        className="w-full max-w-xl overflow-hidden rounded-lg border border-nh-border bg-nh-surface shadow-2xl shadow-black/50"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex h-12 items-center gap-2 border-b border-nh-border px-3">
          <Search size={16} strokeWidth={1.75} className="text-nh-muted" aria-hidden />
          <input
            autoFocus
            role="combobox"
            aria-expanded="true"
            aria-controls={idLista}
            aria-activedescendant={seleccionado ? `${idLista}-${seleccionado.id}` : undefined}
            value={consulta}
            onChange={(e) => {
              setConsulta(e.target.value);
              setActivo(0);
            }}
            onKeyDown={onTecla}
            placeholder={modo === 'atajos' ? 'Filtrar atajos…' : 'Ir a un módulo o buscar un comando…'}
            className="h-full flex-1 bg-transparent text-sm text-nh-strong outline-none placeholder:text-nh-muted"
          />
          <Kbd>Esc</Kbd>
        </div>

        <ul ref={listaRef} id={idLista} role="listbox" className="max-h-[50vh] overflow-y-auto py-2">
          {grupos.length === 0 && <li className="px-4 py-6 text-center text-[13px] text-nh-muted">Sin resultados para «{consulta}»</li>}
          {grupos.map(({ grupo, items }) => (
            <li key={grupo} role="presentation">
              <p className="px-4 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wider text-nh-muted">{grupo}</p>
              <ul role="group" aria-label={grupo}>
                {items.map((c) => {
                  const esActivo = c.id === seleccionado?.id;
                  return (
                    <li
                      key={c.id}
                      id={`${idLista}-${c.id}`}
                      data-id={c.id}
                      role="option"
                      aria-selected={esActivo}
                      aria-disabled={!c.ejecutar}
                      onMouseMove={() => c.ejecutar && setActivo(ejecutables.indexOf(c))}
                      onClick={() => c.ejecutar?.()}
                      className={cn(
                        'mx-2 flex h-9 items-center gap-3 rounded-md px-2 text-[13px]',
                        c.ejecutar ? 'cursor-pointer' : 'cursor-default',
                        esActivo ? 'bg-nh-active text-nh-strong' : 'text-nh-text',
                      )}
                    >
                      <c.icono size={16} strokeWidth={1.75} aria-hidden className={esActivo ? 'text-nh-primary-bright' : 'text-nh-muted'} />
                      <span className="flex-1 truncate">{c.titulo}</span>
                      {c.detalle && <span className="hidden font-mono text-[11px] text-nh-muted sm:inline">{c.detalle}</span>}
                      {c.atajo && <Kbd>{etiquetaCombo(c.atajo)}</Kbd>}
                      {esActivo && <CornerDownLeft size={14} aria-hidden className="text-nh-muted" />}
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ul>

        <div className="flex items-center gap-3 border-t border-nh-border px-4 py-2 text-[11px] text-nh-muted">
          <span className="flex items-center gap-1"><Kbd>↑</Kbd><Kbd>↓</Kbd> navegar</span>
          <span className="flex items-center gap-1"><Kbd>Enter</Kbd> abrir</span>
          <span className="ml-auto hidden sm:inline">La búsqueda de SKUs llega en el Hito 2</span>
        </div>
      </div>
    </div>
  );
}