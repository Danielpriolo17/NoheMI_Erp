'use client';

import { type KeyboardEvent, useEffect, useId, useState } from 'react';
import { UserRound, X } from 'lucide-react';
import { type ResponsableTransporte, ResponsablesTransporte } from '@nohemi/contracts';
import { IconButton, cn } from '@nohemi/ui';
import { useDiferido } from '@/hooks/useDiferido';
import { api } from '@/lib/api';

interface Props {
  valor: ResponsableTransporte | null;
  onElegir: (r: ResponsableTransporte | null) => void;
  error?: string | undefined;
}

/** Busca entre los usuarios activos a quien responde por la mercancía en el camino. */
export function SelectorResponsable({ valor, onElegir, error }: Props) {
  const id = useId();
  const [q, setQ] = useState('');
  const [abierto, setAbierto] = useState(false);
  const [activo, setActivo] = useState(0);
  const [opciones, setOpciones] = useState<ResponsableTransporte[]>([]);
  const diferido = useDiferido(q.trim());

  useEffect(() => {
    if (!abierto) return;
    let vigente = true;
    void api(`/inventario/traslados/responsables${diferido ? `?q=${encodeURIComponent(diferido)}` : ''}`, { esquema: ResponsablesTransporte })
      .then((r) => {
        if (vigente) {
          setOpciones(r);
          setActivo(0);
        }
      })
      .catch(() => vigente && setOpciones([]));
    return () => {
      vigente = false;
    };
  }, [diferido, abierto]);

  const elegir = (r: ResponsableTransporte) => {
    onElegir(r);
    setQ('');
    setAbierto(false);
  };
  const alTeclear = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActivo((a) => Math.min(a + 1, opciones.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActivo((a) => Math.max(a - 1, 0));
    } else if (e.key === 'Enter' && abierto && opciones[activo]) {
      e.preventDefault();
      elegir(opciones[activo]);
    } else if (e.key === 'Escape') {
      setAbierto(false);
    }
  };

  return (
    <div className="relative">
      <label htmlFor={id} className="mb-1.5 block text-[12px] font-medium text-nh-text">
        Responsable del transporte
      </label>
      {valor ? (
        <div className={cn('flex h-10 items-center gap-2 rounded-md border bg-nh-canvas px-3 text-[13px]', error ? 'border-nh-danger' : 'border-nh-border')}>
          <UserRound size={15} className="text-nh-muted" aria-hidden />
          <span className="min-w-0 flex-1 truncate text-nh-strong">
            {valor.nombre} <span className="text-[11px] text-nh-muted">{valor.rol}</span>
          </span>
          <IconButton etiqueta="Cambiar responsable" onClick={() => onElegir(null)} className="text-nh-muted hover:bg-white/5">
            <X size={14} />
          </IconButton>
        </div>
      ) : (
        <input
          id={id}
          role="combobox"
          aria-expanded={abierto}
          aria-controls={`${id}-lista`}
          aria-invalid={Boolean(error)}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setAbierto(true);
          }}
          onFocus={() => setAbierto(true)}
          onBlur={() => window.setTimeout(() => setAbierto(false), 150)}
          onKeyDown={alTeclear}
          placeholder="Nombre o usuario de quien lleva la mercancía…"
          autoComplete="off"
          className={cn(
            'h-10 w-full rounded-md border bg-nh-canvas px-3 text-sm text-nh-strong outline-none placeholder:text-nh-muted/70 focus:border-nh-primary-bright focus:ring-1 focus:ring-nh-primary-bright',
            error ? 'border-nh-danger' : 'border-nh-border',
          )}
        />
      )}
      {abierto && !valor && opciones.length > 0 && (
        <ul id={`${id}-lista`} role="listbox" className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-md border border-nh-border bg-nh-surface py-1 shadow-xl">
          {opciones.map((r, i) => (
            <li
              key={r.id}
              role="option"
              aria-selected={i === activo}
              onMouseDown={(e) => {
                e.preventDefault();
                elegir(r);
              }}
              className={cn('cursor-pointer px-3 py-1.5 text-[13px]', i === activo ? 'bg-nh-primary/20 text-nh-strong' : 'text-nh-text hover:bg-white/5')}
            >
              {r.nombre} <span className="text-[11px] text-nh-muted">{r.rol}</span>
            </li>
          ))}
        </ul>
      )}
      {error ? <p className="mt-1 text-[12px] text-nh-danger">{error}</p> : <p className="mt-1 text-[12px] text-nh-muted">Si algo falta al llegar, el faltante queda a su cargo en investigación.</p>}
    </div>
  );
}