import { cn } from '../cn';

export type EstadoPunto = 'ok' | 'alerta' | 'error' | 'inactivo';

const COLOR: Record<EstadoPunto, string> = {
  ok: 'bg-nh-success',
  alerta: 'bg-nh-warning',
  error: 'bg-nh-danger',
  inactivo: 'bg-nh-muted',
};

/** Punto indicador de estado; `pulso` para estados en vivo. */
export function StatusDot({ estado, pulso = false, etiqueta }: { estado: EstadoPunto; pulso?: boolean; etiqueta: string }) {
  return (
    <span className="relative inline-flex size-2" role="img" aria-label={etiqueta}>
      {pulso && <span className={cn('absolute inline-flex size-full animate-ping rounded-full opacity-60', COLOR[estado])} />}
      <span className={cn('relative inline-flex size-2 rounded-full', COLOR[estado])} />
    </span>
  );
}