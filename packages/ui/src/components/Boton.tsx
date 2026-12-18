import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '../cn';

export type VarianteBoton = 'primario' | 'secundario' | 'peligro' | 'fantasma';

const VARIANTES: Record<VarianteBoton, string> = {
  primario: 'bg-nh-primary text-white hover:bg-nh-primary-bright',
  secundario: 'border border-nh-border bg-nh-surface text-nh-text hover:bg-nh-surface-hover hover:text-nh-strong',
  peligro: 'bg-nh-danger text-white hover:bg-nh-danger/90',
  fantasma: 'text-nh-text hover:bg-white/5 hover:text-nh-strong',
};

interface BotonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variante?: VarianteBoton;
  cargando?: boolean;
  icono?: ReactNode;
  children: ReactNode;
}

/** Botón del Design System. `cargando` lo deshabilita y muestra un indicador. */
export function Boton({ variante = 'primario', cargando = false, icono, children, className, disabled, type = 'button', ...props }: BotonProps) {
  return (
    <button
      type={type}
      disabled={disabled || cargando}
      aria-busy={cargando || undefined}
      className={cn(
        'inline-flex h-9 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md px-4 text-13px font-semibold transition-colors',
        'disabled:cursor-not-allowed disabled:opacity-50',
        VARIANTES[variante],
        className,
      )}
      {...props}
    >
      {cargando ? (
        <span className="size-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />
      ) : (
        icono
      )}
      {children}
    </button>
  );
}