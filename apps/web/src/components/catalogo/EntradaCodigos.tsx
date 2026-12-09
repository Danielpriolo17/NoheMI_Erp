'use client';

import { type KeyboardEvent as ReactKeyboardEvent, useState } from 'react';
import { X } from 'lucide-react';
import { CodigoBarras, tipoCodigoBarras } from '@nohemi/contracts';
import { cn } from '@nohemi/ui';

interface Props {
  codigos: readonly string[];
  onCambiar: (codigos: string[]) => void;
  etiqueta: string;
  /** Errores del formulario por posición: { 0: 'Código repetido' }. */
  errores?: Readonly<Record<number, string>>;
  disabled?: boolean;
}

const ETIQUETA_TIPO = { EAN13: 'EAN-13', EAN8: 'EAN-8', UPCA: 'UPC-A', GTIN14: 'GTIN-14', INTERNO: 'Interno' } as const;

/**
 * Códigos de barras de una presentación. El lector (modo teclado) termina cada lectura
 * con Enter: el código se agrega sin enviar el formulario. Valida el dígito de control GTIN.
 */
export function EntradaCodigos({ codigos, onCambiar, etiqueta, errores = {}, disabled = false }: Props) {
  const [texto, setTexto] = useState('');
  const [error, setError] = useState<string | null>(null);

  const agregar = () => {
    const r = CodigoBarras.safeParse(texto);
    if (!texto.trim()) return;
    if (!r.success) return setError(r.error.issues[0]?.message ?? 'Código no válido');
    if (codigos.includes(r.data)) return setError(`El código ${r.data} ya está en esta presentación`);
    onCambiar([...codigos, r.data]);
    setTexto('');
    setError(null);
  };

  const onTecla = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',' || (e.key === 'Tab' && texto.trim())) {
      e.preventDefault();
      agregar();
    } else if (e.key === 'Backspace' && !texto && codigos.length > 0) {
      onCambiar(codigos.slice(0, -1));
    }
  };

  const mensaje = error ?? Object.values(errores)[0];
  return (
    <div className="space-y-1">
      <div
        className={cn(
          'flex min-h-9 flex-wrap items-center gap-1 rounded-md border bg-nh-canvas px-1.5 py-1 focus-within:border-nh-primary-bright focus-within:ring-1 focus-within:ring-nh-primary-bright',
          mensaje ? 'border-nh-danger' : 'border-nh-border',
          disabled && 'opacity-60',
        )}
      >
        {codigos.map((c, i) => (
          <span
            key={c}
            className={cn(
              'inline-flex h-6 items-center gap-1 rounded bg-white/5 pl-1.5 font-mono text-[11px] text-nh-strong ring-1 ring-inset',
              errores[i] ? 'ring-nh-danger' : 'ring-nh-border',
              disabled && 'pr-1.5',
            )}
            title={errores[i] ?? ETIQUETA_TIPO[tipoCodigoBarras(c)]}
          >
            {c}
            <span className="font-sans text-[10px] text-nh-muted">{ETIQUETA_TIPO[tipoCodigoBarras(c)]}</span>
            {!disabled && (
              <button
                type="button"
                onClick={() => onCambiar(codigos.filter((x) => x !== c))}
                className="flex size-5 items-center justify-center rounded text-nh-muted hover:bg-white/10 hover:text-nh-strong"
                aria-label={`Quitar el código ${c}`}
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
            onBlur={agregar}
            aria-label={etiqueta}
            aria-invalid={mensaje ? true : undefined}
            placeholder={codigos.length ? '' : 'Escanee o escriba y pulse Enter'}
            autoComplete="off"
            spellCheck={false}
            className="h-6 min-w-9rem flex-1 bg-transparent px-1 font-mono text-[12px] text-nh-strong outline-none placeholder:font-sans placeholder:text-nh-muted/70"
          />
        )}
        {disabled && codigos.length === 0 && <span className="px-1 text-[12px] text-nh-muted">Sin códigos</span>}
      </div>
      {mensaje && <p className="text-[11px] text-nh-danger">{mensaje}</p>}
    </div>
  );
}
