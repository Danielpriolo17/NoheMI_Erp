import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '../cn';

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  etiqueta: string;
  children: ReactNode;
  insignia?: number;
}

/** Botón compacto solo con icono; `insignia` muestra contador rojo (alertas). */
export function IconButton({ etiqueta, children, insignia, className, type = 'button', ...props }: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={insignia ? `${etiqueta} (${insignia})` : etiqueta}
      title={etiqueta}
      className={cn(
        'relative inline-flex size-8 items-center justify-center rounded-md text-white/80',
        'transition-colors hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-40',
        className,
      )}
      {...props}
    >
      {children}
      {insignia !== undefined && insignia > 0 && (
        <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-nh-danger px-1 text-[10px] font-bold tabular-nums text-white">
          {insignia > 99 ? '99+' : insignia}
        </span>
      )}
    </button>
  );
}