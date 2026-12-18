'use client';

import Link from 'next/link';
import { AlertTriangle, Warehouse } from 'lucide-react';
import { DisponibilidadKit } from '@nohemi/contracts';
import { Alerta, Card, cn } from '@nohemi/ui';
import { useRecurso } from '@/hooks/useRecurso';
import { formatoCantidad, rutaProducto } from '@/lib/catalogo';

/** RF-07 · Kits vendibles por bodega, calculados con el componente más escaso. */
export function DisponibilidadKitCard({ kitId }: { kitId: string }) {
  const d = useRecurso(`/catalogo/productos/${kitId}/disponibilidad-kit`, DisponibilidadKit);
  return (
    <Card icono={<Warehouse size={20} strokeWidth={1.75} />} titulo="Disponibilidad del kit" descripcion="Kits completos que se pueden vender hoy, según el componente más escaso.">
      {d.error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{d.error}</Alerta>}
      {d.datos && d.datos.bodegas.length === 0 && <p className="text-[12px] text-nh-muted">No hay bodegas que facturen.</p>}
      {d.datos && d.datos.bodegas.length > 0 && (
        <ul className="-mx-4 divide-y divide-nh-border border-y border-nh-border text-[12px]">
          {d.datos.bodegas.map((b) => (
            <li key={b.bodega.id} className="flex items-start gap-3 px-4 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-nh-strong">
                  {b.bodega.nombre} <span className="font-mono text-[11px] text-nh-muted">{b.bodega.codigo}</span>
                </p>
                <p className="truncate text-[11px] text-nh-muted">
                  {b.limitante ? (
                    <>
                      Limita{' '}
                      <Link href={rutaProducto(b.limitante.id)} className="font-mono text-nh-text hover:underline">
                        {b.limitante.sku}
                      </Link>{' '}
                      ({b.limitante.bloqueado ? 'bloqueado para la venta' : `${formatoCantidad(b.limitante.disponible)} disponibles`})
                    </>
                  ) : (
                    b.bodega.sucursal
                  )}
                </p>
              </div>
              <span className={cn('font-mono text-base font-semibold tabular-nums', Number(b.disponible) > 0 ? 'text-nh-success' : 'text-nh-muted')}>
                {formatoCantidad(b.disponible)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}