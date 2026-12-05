import { UMBRAL_ALERTA_USO } from '@nohemi/contracts';
import { cn } from '@nohemi/ui';
import { formatoEntero } from '@/lib/formato';

/** Uso del rango: verde, ámbar desde el 85 % (RF-03) y rojo al agotarse. */
export function BarraUso({ porcentaje, className }: { porcentaje: number; className?: string }) {
  const color = porcentaje >= 100 ? 'bg-nh-danger' : porcentaje >= UMBRAL_ALERTA_USO * 100 ? 'bg-nh-warning' : 'bg-nh-success';
  return (
    <div className={cn('flex items-center gap-2', className)}>
      <div
        role="meter"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={porcentaje}
        aria-label="Uso del rango"
        className="h-1.5 w-20 overflow-hidden rounded-full bg-nh-border"
      >
        <div className={cn('h-full rounded-full', color)} style={{ width: `${Math.min(porcentaje, 100)}%` }} />
      </div>
      <span className="w-12 text-right font-mono text-[12px] tabular-nums text-nh-text">{formatoEntero(porcentaje)} %</span>
    </div>
  );
}