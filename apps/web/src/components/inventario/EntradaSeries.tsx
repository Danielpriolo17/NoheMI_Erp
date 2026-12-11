'use client';

import { type ClipboardEvent, type KeyboardEvent as ReactKeyboardEvent, useState } from 'react';
import { X } from 'lucide-react';
import { NumeroSerie } from '@nohemi/contracts';
import { cn } from '@nohemi/ui';

interface Props {
  series: readonly string[];
  onCambiar: (series: string[]) => void;
  etiqueta: string;
  /** Cuántas se esperan (una por unidad); null = sin límite. */
  esperadas: number | null;
  disabled?: boolean;
}

/**
 * RF-09 · Números de serie: el lector termina cada lectura con Enter; también se pueden
 * pegar varias a la vez (una por línea, coma o punto y coma).
 */
export function EntradaSeries({ series, onCambiar, etiqueta, esperadas, disabled = false }: Props) {
  const [texto, setTexto] = useState('');
  const [error, setError] = useState<string | null>(null);

  const agregar = (valores: readonly string[]) => {
    const nuevas = [...series];
    for (const v of valores.map((x) => x.trim()).filter(Boolean)) {
      const r = NumeroSerie.safeParse(v);
      if (!r.success) return setError(`${v}: ${r.error.issues[0]?.message ?? 'serie no válida'}`);
      if (nuevas.includes(r.data)) return setError(`La serie ${r.data} ya está en la lista`);
      nuevas.push(r.data);
    }
    onCambiar(nuevas);
    setTexto('');
    setError(null);
  };

  const onTecla = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',' || e.key === ';') {
      e.preventDefault();
      agregar([texto]);
    } else if (e.key === 'Backspace' && !texto && series.length > 0) {
      onCambiar(series.slice(0, -1));
    }
  };

  const onPegar = (e: ClipboardEvent<HTMLInputElement>) => {
    const partes = e.clipboardData.getData('text').split(/[\n\r,;\t]+/);
    if (partes.length > 1) {
      e.preventDefault();
      agregar(partes);
    }
  };

  const faltan = esperadas === null ? 0 : esperadas - series.length;
  return (
    <div className="space-y-1">
      <div
        className={cn(
          'flex min-h-9 flex-wrap items-center gap-1 rounded-md border bg-nh-canvas px-1.5 py-1 focus-within:border-nh-primary-bright focus-within:ring-1 focus-within:ring-nh-primary-bright',
          error ? 'border-nh-danger' : 'border-nh-border',
          disabled && 'opacity-60',
        )}
      >
        {series.map((s) => (
          <span key={s} className={cn('inline-flex h-6 items-center gap-1 rounded bg-white/5 pl-1.5 font-mono text-[11px] text-nh-strong ring-1 ring-inset ring-nh-border', disabled && 'pr-1.5')}>
            {s}
            {!disabled && (
              <button
                type="button"
                onClick={() => onCambiar(series.filter((x) => x !== s))}
                className="flex size-5 items-center justify-center rounded text-nh-muted hover:bg-white/10 hover:text-nh-strong"
                aria-label={`Quitar la serie ${s}`}
              >
                <X size={12} />
              </button>
            )}
          </span>
        ))}
        {!disabled && (
          <input
            value={texto}
            onChange={(e) => {
              setTexto(e.target.value);
              setError(null);
            }}
            onKeyDown={onTecla}
            onPaste={onPegar}
            onBlur={() => texto.trim() && agregar([texto])}
            aria-label={etiqueta}
            placeholder={series.length ? '' : 'Escanee cada serie y pulse Enter'}
            autoComplete="off"
            spellCheck={false}
            className="h-6 min-w-10rem flex-1 bg-transparent px-1 font-mono text-[12px] uppercase text-nh-strong outline-none placeholder:font-sans placeholder:normal-case placeholder:text-nh-muted/70"
          />
        )}
      </div>
      {error ? (
        <p className="text-[11px] text-nh-danger">{error}</p>
      ) : (
        esperadas !== null && (
          <p className={cn('text-[11px]', faltan === 0 ? 'text-nh-success' : 'text-nh-muted')}>
            {series.length} de {esperadas} series{faltan > 0 ? ` · faltan ${faltan}` : faltan < 0 ? ` · sobran ${-faltan}` : ''}
          </p>
        )
      )}
    </div>
  );
}