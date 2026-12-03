import { cn } from '../cn';

export interface Kpi {
  etiqueta: string;
  valor: string;
  tono?: 'neutro' | 'exito' | 'peligro';
}

/** Fila horizontal de métricas sin bordes de tarjeta (números tabulares). */
export function KpiRow({ items, className }: { items: readonly Kpi[]; className?: string }) {
  return (
    <dl className={cn('flex flex-wrap gap-x-10 gap-y-4', className)}>
      {items.map((k) => (
        <div key={k.etiqueta} className="min-w-28">
          <dt className="text-[11px] font-medium uppercase tracking-wider text-nh-muted">{k.etiqueta}</dt>
          <dd
            className={cn(
              'mt-1 text-2xl font-semibold tabular-nums',
              k.tono === 'exito' && 'text-nh-success',
              k.tono === 'peligro' && 'text-nh-danger',
              (!k.tono || k.tono === 'neutro') && 'text-nh-strong',
            )}
          >
            {k.valor}
          </dd>
        </div>
      ))}
    </dl>
  );
}