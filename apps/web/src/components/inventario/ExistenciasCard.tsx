'use client';

import Link from 'next/link';
import { AlertTriangle, History, Warehouse } from 'lucide-react';
import { ExistenciasProducto } from '@nohemi/contracts';
import { Alerta, Card, cn } from '@nohemi/ui';
import { useRecurso } from '@/hooks/useRecurso';
import { formatoPesos } from '@/lib/formato';
import { formatoCantidadInv, formatoCosto, rutaKardex } from '@/lib/inventario';

/** RF-06 · Existencias del producto por bodega (unidad base y empaques), con acceso al Kardex. */
export function ExistenciasCard({ productoId, unidadBase }: { productoId: string; unidadBase: string }) {
  const e = useRecurso(`/inventario/existencias/producto/${productoId}`, ExistenciasProducto);
  const d = e.datos;
  return (
    <Card
      icono={<Warehouse size={20} strokeWidth={1.75} />}
      titulo="Existencias"
      descripcion={d ? `${formatoCantidadInv(d.total.fisico)} ${unidadBase} · ${d.total.equivalencia}` : undefined}
      extra={
        <Link href={rutaKardex(productoId)} className="inline-flex items-center gap-1 text-[12px] text-nh-primary-bright hover:underline">
          <History size={13} aria-hidden /> Kardex
        </Link>
      }
    >
      {e.error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{e.error}</Alerta>}
      {d && d.porBodega.length === 0 && <p className="text-[12px] text-nh-muted">Sin movimientos de inventario todavía.</p>}
      {d && d.porBodega.length > 0 && (
        <ul className="-mx-4 divide-y divide-nh-border border-y border-nh-border text-[12px]">
          {d.porBodega.map((b) => (
            <li key={b.bodega.id}>
              <Link href={rutaKardex(productoId, b.bodega.id)} className="flex items-start gap-3 px-4 py-2 hover:bg-white/0.03">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-nh-strong">{b.bodega.nombre}</span>
                  <span className="block truncate font-mono text-[11px] text-nh-muted">{b.equivalencia}</span>
                </span>
                <span className="text-right font-mono tabular-nums">
                  <span className={cn('block font-semibold', Number(b.disponible) > 0 ? 'text-nh-strong' : 'text-nh-muted')}>{formatoCantidadInv(b.disponible)}</span>
                  <span className="block text-[10px] text-nh-muted">disponible</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {d && (d.cpp !== undefined || d.valor !== undefined) && (
        <p className="mt-3 flex justify-between text-[12px] text-nh-muted">
          {d.cpp !== undefined && <span>Costo prom. <span className="font-mono text-nh-strong">{formatoCosto(d.cpp)}</span></span>}
          {d.valor !== undefined && <span>Valor <span className="font-mono text-nh-strong">{formatoPesos(d.valor)}</span></span>}
        </p>
      )}
    </Card>
  );
}