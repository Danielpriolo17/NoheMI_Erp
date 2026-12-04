import type { ReactNode } from 'react';
import { cn } from '../cn';

export type TonoAlerta = 'info' | 'exito' | 'alerta' | 'peligro';

const TONOS: Record<TonoAlerta, string> = {
  info: 'border-nh-primary/40 bg-nh-primary/10 text-nh-primary-bright',
  exito: 'border-nh-success/40 bg-nh-success/10 text-nh-success',
  alerta: 'border-nh-warning/40 bg-nh-warning/10 text-nh-warning',
  peligro: 'border-nh-danger/40 bg-nh-danger/10 text-nh-danger',
};

/** Mensaje en línea. Los de peligro se anuncian de inmediato a lectores de pantalla. */
export function Alerta({ tono = 'info', icono, children, className }: { tono?: TonoAlerta; icono?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div role={tono === 'peligro' ? 'alert' : 'status'} className={cn('flex items-start gap-2 rounded-md border px-3 py-2 text-[13px]', TONOS[tono], className)}>
      {icono && <span className="mt-0.5 shrink-0">{icono}</span>}
      <div className="min-w-0">{children}</div>
    </div>
  );
}