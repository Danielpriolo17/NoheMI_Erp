import { cn } from '@nohemi/ui';
import { type Carga, formatoKg, formatoM3, ocupacion } from '@/lib/despachos';

interface Props {
  carga: Carga;
  vehiculo: { placa: string; capacidadKg: string; capacidadM3: string } | undefined;
  className?: string;
}

/** Barras de ocupación del vehículo por peso y por volumen (RF-16): verde, ámbar desde 85 %, rojo si excede. */
export function MedidorCarga({ carga, vehiculo, className }: Props) {
  const o = ocupacion(carga, vehiculo);
  const fila = (etiqueta: string, actual: string, capacidad: string | null, pct: number) => {
    const tono = pct > 100.0001 ? 'bg-nh-danger' : pct >= 85 ? 'bg-nh-warning' : 'bg-nh-success';
    return (
      <div>
        <div className="flex items-baseline justify-between gap-2 text-[12px] tabular-nums">
          <span className="text-nh-muted">{etiqueta}</span>
          <span className={cn('font-mono', pct > 100.0001 ? 'font-semibold text-nh-danger' : 'text-nh-strong')}>
            {actual}
            {capacidad && <span className="text-nh-muted"> / {capacidad}</span>}
          </span>
        </div>
        <div
          className="mt-1 h-1.5 overflow-hidden rounded-full bg-nh-canvas"
          role="meter"
          aria-label={`Ocupación por ${etiqueta.toLowerCase()}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(pct)}
        >
          <div className={cn('h-full rounded-full transition-[width]', tono)} style={{ width: `${Math.min(100, pct)}%` }} />
        </div>
      </div>
    );
  };
  return (
    <div className={cn('space-y-2', className)}>
      {fila('Peso', formatoKg(carga.pesoKg), vehiculo ? formatoKg(vehiculo.capacidadKg) : null, o.kg)}
      {fila('Volumen', formatoM3(carga.volumenM3), vehiculo ? formatoM3(vehiculo.capacidadM3) : null, o.m3)}
      {o.excede && vehiculo && <p className="text-[11px] font-medium text-nh-danger">La carga supera la capacidad de {vehiculo.placa}.</p>}
    </div>
  );
}