import { type ReactNode, type TextareaHTMLAttributes, useId } from 'react';
import { cn } from '../cn';

interface AreaTextoProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'id'> {
  etiqueta: string;
  error?: string | undefined;
  ayuda?: ReactNode;
}

/** Texto de varias líneas con el estilo de Campo. */
export function AreaTexto({ etiqueta, error, ayuda, className, rows = 3, ...props }: AreaTextoProps) {
  const id = useId();
  const idDescripcion = `${id}-desc`;
  return (
    <div className={cn('space-y-1.5', className)}>
      <label htmlFor={id} className="block text-[12px] font-medium text-nh-text">
        {etiqueta}
      </label>
      <textarea
        id={id}
        rows={rows}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || ayuda ? idDescripcion : undefined}
        className={cn(
          'w-full resize-y rounded-md border bg-nh-canvas px-3 py-2 text-sm text-nh-strong outline-none transition-colors',
          'placeholder:text-nh-muted/70 focus:border-nh-primary-bright focus:ring-1 focus:ring-nh-primary-bright disabled:cursor-not-allowed disabled:opacity-60',
          error ? 'border-nh-danger' : 'border-nh-border',
        )}
        {...props}
      />
      {(error || ayuda) && (
        <p id={idDescripcion} className={cn('text-[12px]', error ? 'text-nh-danger' : 'text-nh-muted')}>
          {error ?? ayuda}
        </p>
      )}
    </div>
  );
}