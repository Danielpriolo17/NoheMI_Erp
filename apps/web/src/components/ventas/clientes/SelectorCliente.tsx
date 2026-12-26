'use client';

import { type KeyboardEvent as ReactKeyboardEvent, useId, useState } from 'react';
import { Search, X } from 'lucide-react';
import { type ClienteResumen, ListaClientes } from '@nohemi/contracts';
import { IconButton, cn } from '@nohemi/ui';
import { useDiferido } from '@/hooks/useDiferido';
import { useRecurso } from '@/hooks/useRecurso';
import { InsigniaCredito } from './EstadoCreditoCliente';

interface Props {
  etiqueta: string;
  valor: ClienteResumen | null;
  onCambio: (c: ClienteResumen | null) => void;
  placeholder?: string;
  className?: string;
}

/** Buscador de clientes activos por nombre o documento, operable con teclado. */
export function SelectorCliente({ etiqueta, valor, onCambio, placeholder = 'Nombre o NIT / cédula del cliente…', className }: Props) {
  const id = useId();
  const [q, setQ] = useState('');
  const [abierto, setAbierto] = useState(false);
  const [activo, setActivo] = useState(0);
  const qDiferido = useDiferido(q.trim(), 200);
  const buscar = abierto && qDiferido.length >= 2;
  const r = useRecurso(buscar ? `/ventas/clientes?limite=8&q=${encodeURIComponent(qDiferido)}` : null, ListaClientes);
  const opciones = buscar ? (r.datos?.elementos ?? []) : [];
  const indice = Math.min(activo, Math.max(opciones.length - 1, 0));
  const listo = buscar && !r.cargando && qDiferido === q.trim();

  const elegir = (c: ClienteResumen | undefined) => {
    if (!c) return;
    onCambio(c);
    setQ('');
    setActivo(0);
    setAbierto(false);
  };

  const onTecla = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (opciones.length) setActivo((indice + (e.key === 'ArrowDown' ? 1 : -1) + opciones.length) % opciones.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (listo) elegir(opciones[indice]);
    } else if (e.key === 'Escape' && q) {
      e.preventDefault();
      e.stopPropagation();
      setQ('');
    }
  };

  if (valor) {
    return (
      <div className={className}>
        <span className="mb-1.5 block text-[12px] font-medium text-nh-text">{etiqueta}</span>
        <div className="flex h-9 items-center gap-2 rounded-md border border-nh-border bg-nh-canvas pl-3 pr-1 text-[13px]">
          <span className="min-w-0 flex-1 truncate">
            <span className="font-medium text-nh-strong">{valor.razonSocial}</span> <span className="font-mono text-[11px] text-nh-muted">{valor.identificacion}</span>
          </span>
          <InsigniaCredito estado={valor.estadoCredito} />
          <IconButton etiqueta="Quitar cliente" onClick={() => onCambio(null)} className="size-7 text-nh-muted hover:bg-white/5 hover:text-nh-strong">
            <X size={14} />
          </IconButton>
        </div>
      </div>
    );
  }

  const mostrar = abierto && q.trim().length >= 2;
  return (
    <div className={cn('relative', className)}>
      <label htmlFor={id} className="mb-1.5 block text-[12px] font-medium text-nh-text">
        {etiqueta}
      </label>
      <Search size={14} className="pointer-events-none absolute bottom-0 left-2.5 top-[1.6rem] my-auto text-nh-muted" aria-hidden />
      <input
        id={id}
        role="combobox"
        aria-expanded={mostrar}
        aria-controls={`${id}-lista`}
        aria-activedescendant={mostrar && opciones[indice] ? `${id}-${opciones[indice].id}` : undefined}
        autoComplete="off"
        spellCheck={false}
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
        className="h-9 w-full rounded-md border border-nh-border bg-nh-canvas pl-8 pr-3 text-[13px] text-nh-strong outline-none placeholder:text-nh-muted/70 focus:border-nh-primary-bright focus:ring-1 focus:ring-nh-primary-bright"
      />
      {mostrar && (
        <ul id={`${id}-lista`} role="listbox" aria-label={etiqueta} className="absolute inset-x-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-md border border-nh-border bg-nh-surface py-1 shadow-xl">
          {listo && opciones.length === 0 && <li className="px-3 py-2 text-[12px] text-nh-muted">Sin clientes para «{q.trim()}»</li>}
          {!listo && <li className="px-3 py-2 text-[12px] text-nh-muted">Buscando…</li>}
          {listo &&
            opciones.map((c, n) => (
              <li
                key={c.id}
                id={`${id}-${c.id}`}
                role="option"
                aria-selected={n === indice}
                onMouseDown={(e) => {
                  e.preventDefault();
                  elegir(c);
                }}
                onMouseMove={() => n !== indice && setActivo(n)}
                className={cn('flex cursor-pointer items-center gap-2 px-3 py-1.5 text-[12px]', n === indice && 'bg-nh-active')}
              >
                <span className="min-w-0 flex-1 truncate text-nh-strong">{c.razonSocial}</span>
                <span className="shrink-0 font-mono text-[11px] text-nh-muted">{c.identificacion}</span>
                <InsigniaCredito estado={c.estadoCredito} />
              </li>
            ))}
        </ul>
      )}
    </div>
  );
}