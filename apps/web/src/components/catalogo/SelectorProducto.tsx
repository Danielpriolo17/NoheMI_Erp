'use client';

import { type KeyboardEvent as ReactKeyboardEvent, useId, useState } from 'react';
import { Layers, Search } from 'lucide-react';
import type { ProductoResumen } from '@nohemi/contracts';
import { cn } from '@nohemi/ui';
import { useBusquedaProductos } from '@/hooks/useBusquedaProductos';

interface Props {
  etiqueta: string;
  onElegir: (p: ProductoResumen) => void;
  /** Productos que no se ofrecen (el propio, los ya agregados…). */
  excluir?: ReadonlySet<string>;
  /** Motivo por el que un resultado no se puede elegir (null = elegible). */
  bloqueo?: (p: ProductoResumen) => string | null;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}

/** Buscador de productos con lista desplegable, operable con teclado y lector de códigos. */
export function SelectorProducto({ etiqueta, onElegir, excluir, bloqueo, placeholder = 'Buscar por SKU, código o nombre…', disabled = false, className }: Props) {
  const id = useId();
  const [q, setQ] = useState('');
  const [abierto, setAbierto] = useState(false);
  const [activo, setActivo] = useState(0);
  const busqueda = useBusquedaProductos({ q, limite: 10 }, abierto && q.trim().length >= 2, 150);
  const opciones = busqueda.elementos.filter((p) => !excluir?.has(p.id));
  const indice = Math.min(activo, Math.max(opciones.length - 1, 0));

  const elegir = (p: ProductoResumen | undefined) => {
    if (!p || bloqueo?.(p)) return;
    onElegir(p);
    setQ('');
    setActivo(0);
  };

  const onTecla = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (opciones.length) setActivo((indice + (e.key === 'ArrowDown' ? 1 : -1) + opciones.length) % opciones.length);
    } else if (e.key === 'Enter') {
      // Nunca envía el formulario que lo contiene
      e.preventDefault();
      if (busqueda.listo) elegir(opciones[indice]);
    } else if (e.key === 'Escape' && q) {
      e.preventDefault();
      e.stopPropagation();
      setQ('');
    }
  };

  const mostrar = abierto && q.trim().length >= 2;
  return (
    <div className={cn('relative', className)}>
      <label htmlFor={id} className="sr-only">
        {etiqueta}
      </label>
      <Search size={14} className="pointer-events-none absolute inset-y-0 left-2.5 my-auto text-nh-muted" aria-hidden />
      <input
        id={id}
        role="combobox"
        aria-expanded={mostrar}
        aria-controls={`${id}-lista`}
        aria-activedescendant={mostrar && opciones[indice] ? `${id}-${opciones[indice].id}` : undefined}
        autoComplete="off"
        spellCheck={false}
        disabled={disabled}
        value={q}
        placeholder={placeholder}
        onChange={(e) => {
          setQ(e.target.value);
          setActivo(0);
          setAbierto(true);
        }}
        onFocus={() => setAbierto(true)}
        onBlur={() => setTimeout(() => setAbierto(false), 150)}
        onKeyDown={onTecla}
        className="h-9 w-full rounded-md border border-nh-border bg-nh-canvas pl-8 pr-3 text-[13px] text-nh-strong outline-none placeholder:text-nh-muted/70 focus:border-nh-primary-bright focus:ring-1 focus:ring-nh-primary-bright disabled:cursor-not-allowed disabled:opacity-60"
      />
      {mostrar && (
        <ul
          id={`${id}-lista`}
          role="listbox"
          aria-label={etiqueta}
          className="absolute inset-x-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-md border border-nh-border bg-nh-surface py-1 shadow-xl"
        >
          {busqueda.listo && opciones.length === 0 && <li className="px-3 py-2 text-[12px] text-nh-muted">Sin resultados para «{q.trim()}»</li>}
          {!busqueda.listo && <li className="px-3 py-2 text-[12px] text-nh-muted">Buscando…</li>}
          {opciones.map((p, n) => {
            const motivo = bloqueo?.(p) ?? null;
            return (
              <li
                key={p.id}
                id={`${id}-${p.id}`}
                role="option"
                aria-selected={n === indice}
                aria-disabled={motivo ? true : undefined}
                onMouseDown={(e) => {
                  e.preventDefault();
                  elegir(p);
                }}
                onMouseMove={() => n !== indice && setActivo(n)}
                className={cn('flex cursor-pointer items-center gap-2 px-3 py-1.5 text-[12px]', n === indice && 'bg-nh-active', motivo && 'cursor-not-allowed opacity-50')}
              >
                <span className="w-28 shrink-0 truncate font-mono font-semibold text-nh-strong">{p.sku}</span>
                <span className="min-w-0 flex-1 truncate text-nh-text">{p.nombre}</span>
                {p.esKit && <Layers size={12} className="shrink-0 text-nh-primary-bright" aria-label="Kit" />}
                {motivo ? <span className="shrink-0 text-[11px] text-nh-muted">{motivo}</span> : <span className="shrink-0 font-mono text-[11px] text-nh-muted">{p.unidadBase.codigo}</span>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}