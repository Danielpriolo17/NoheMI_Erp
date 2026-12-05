import { type ReactNode, type SelectHTMLAttributes, useId } from 'react';
import { cn } from '../cn';

export interface OpcionSelector {
  readonly valor: string;
  readonly etiqueta: string;
  readonly deshabilitada?: boolean;
}

interface SelectorProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id' | 'children'> {
  etiqueta: string;
  opciones: readonly OpcionSelector[];
  /** Texto de la opción vacía; si se omite no hay opción vacía. */
  vacia?: string;
  error?: string | undefined;
  ayuda?: ReactNode;
}

/** Lista desplegable nativa (accesible y operable con teclado) con el estilo de Campo. */
export function Selector({ etiqueta, opciones, vacia, error, ayuda, className, ...props }: SelectorProps) {
  const id = useId();
  const idDescripcion = `${id}-desc`;
  return (
    <div className={cn('space-y-1.5', className)}>
      <label htmlFor={id} className="block text-[12px] font-medium text-nh-text">
        {etiqueta}
      </label>
      <div className="relative">
        <select
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || ayuda ? idDescripcion : undefined}
          className={cn(
            'h-10 w-full appearance-none rounded-md border bg-nh-canvas pl-3 pr-9 text-sm text-nh-strong outline-none transition-colors',
            'focus:border-nh-primary-bright focus:ring-1 focus:ring-nh-primary-bright disabled:opacity-50',
            error ? 'border-nh-danger' : 'border-nh-border',
          )}
          {...props}
        >
          {vacia !== undefined && <option value="">{vacia}</option>}
          {opciones.map((o) => (
            <option key={o.valor} value={o.valor} disabled={o.deshabilitada}>
              {o.etiqueta}
            </option>
          ))}
        </select>
        <svg viewBox="0 0 24 24" className="pointer-events-none absolute inset-y-0 right-3 my-auto size-4 fill-none stroke-current stroke-2 text-nh-muted" aria-hidden>
          <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
      {(error || ayuda) && (
        <p id={idDescripcion} className={cn('text-[12px]', error ? 'text-nh-danger' : 'text-nh-muted')}>
          {error ?? ayuda}
        </p>
      )}
    </div>
  );
}