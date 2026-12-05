import { type InputHTMLAttributes, type ReactNode, useId } from 'react';
import { cn } from '../cn';

interface CasillaProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'type'> {
  etiqueta: ReactNode;
  descripcion?: ReactNode;
  error?: string | undefined;
}

/** Casilla de verificación con etiqueta y descripción (Espacio la marca). */
export function Casilla({ etiqueta, descripcion, error, className, ...props }: CasillaProps) {
  const id = useId();
  return (
    <div className={cn('flex items-start gap-2.5', className)}>
      <input
        id={id}
        type="checkbox"
        aria-invalid={error ? true : undefined}
        aria-describedby={descripcion || error ? `${id}-desc` : undefined}
        className="mt-0.5 size-4 shrink-0 cursor-pointer rounded border-nh-border bg-nh-canvas accent-nh-primary-bright"
        {...props}
      />
      <div className="min-w-0">
        <label htmlFor={id} className="cursor-pointer text-[13px] text-nh-text">
          {etiqueta}
        </label>
        {(descripcion || error) && (
          <p id={`${id}-desc`} className={cn('text-[12px]', error ? 'text-nh-danger' : 'text-nh-muted')}>
            {error ?? descripcion}
          </p>
        )}
      </div>
    </div>
  );
}