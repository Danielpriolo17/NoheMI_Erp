import { type InputHTMLAttributes, type ReactNode, useId } from 'react';
import { cn } from '../cn';

interface CampoProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  etiqueta: string;
  error?: string | undefined;
  ayuda?: ReactNode;
  icono?: ReactNode;
}

/** Campo de texto con etiqueta, ayuda y error accesibles (aria-invalid / aria-describedby). */
export function Campo({ etiqueta, error, ayuda, icono, className, ...props }: CampoProps) {
  const id = useId();
  const idDescripcion = `${id}-desc`;
  return (
    <div className={cn('space-y-1.5', className)}>
      <label htmlFor={id} className="block text-[12px] font-medium text-nh-text">
        {etiqueta}
      </label>
      <div className="relative">
        {icono && <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-nh-muted">{icono}</span>}
        <input
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || ayuda ? idDescripcion : undefined}
          className={cn(
            'h-10 w-full rounded-md border bg-nh-canvas px-3 text-sm text-nh-strong outline-none transition-colors',
            'placeholder:text-nh-muted/70 focus:border-nh-primary-bright focus:ring-1 focus:ring-nh-primary-bright disabled:cursor-not-allowed disabled:opacity-60',
            icono && 'pl-9',
            error ? 'border-nh-danger' : 'border-nh-border',
          )}
          {...props}
        />
      </div>
      {(error || ayuda) && (
        <p id={idDescripcion} className={cn('text-[12px]', error ? 'text-nh-danger' : 'text-nh-muted')}>
          {error ?? ayuda}
        </p>
      )}
    </div>
  );
}