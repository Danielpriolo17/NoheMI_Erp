import type { ReactNode } from 'react';
import { cn } from '../cn';

interface CardProps {
  icono?: ReactNode;
  titulo: ReactNode;
  descripcion?: ReactNode;
  extra?: ReactNode;
  children?: ReactNode;
  className?: string;
}

/** Tarjeta plana oscura con caja gráfica a la izquierda. */
export function Card({ icono, titulo, descripcion, extra, children, className }: CardProps) {
  return (
    <section className={cn('rounded-md border border-nh-border bg-nh-surface p-4', className)}>
      <div className="flex items-start gap-3">
        {icono && (
          <div className="flex size-10 shrink-0 items-center justify-center rounded-md bg-nh-active text-nh-primary-bright">
            {icono}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <h3 className="truncate text-sm font-semibold text-nh-strong">{titulo}</h3>
            {extra}
          </div>
          {descripcion && <p className="mt-1 text-[13px] leading-5 text-nh-muted">{descripcion}</p>}
        </div>
      </div>
      {children && <div className="mt-4">{children}</div>}
    </section>
  );
}