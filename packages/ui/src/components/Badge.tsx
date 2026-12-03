import type { ReactNode } from 'react';
import { cn } from '../cn';

export type BadgeTono = 'primario' | 'exito' | 'alerta' | 'peligro' | 'neutro';

const TONOS: Record<BadgeTono, string> = {
  primario: 'bg-nh-primary/15 text-nh-primary-bright ring-nh-primary/40',
  exito: 'bg-nh-success/15 text-nh-success ring-nh-success/40',
  alerta: 'bg-nh-warning/15 text-nh-warning ring-nh-warning/40',
  peligro: 'bg-nh-danger/15 text-nh-danger ring-nh-danger/40',
  neutro: 'bg-white/5 text-nh-muted ring-nh-border',
};

/** Badge compacto en mayúsculas: BETA · CONTINGENCIA · CUSTODIA. */
export function Badge({ tono = 'primario', children, className }: { tono?: BadgeTono; children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider ring-1 ring-inset',
        TONOS[tono],
        className,
      )}
    >
      {children}
    </span>
  );
}