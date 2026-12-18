'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Search } from 'lucide-react';
import { ListaInvestigaciones } from '@nohemi/contracts';
import { Alerta, Badge, Card, KpiRow, cn } from '@nohemi/ui';
import { Migas } from '@/components/comun/Migas';
import { useRecurso } from '@/hooks/useRecurso';
import { formatoEntero, formatoPesos } from '@/lib/formato';
import { formatoCantidadInv, formatoFechaHora } from '@/lib/inventario';
import { ESTADOS_INVESTIGACION } from '@/lib/traslados';

const th = 'px-2 py-2 text-left font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-top first:pl-4 last:pr-4';

/** RF-10 · Faltantes de traslado retenidos a cargo de los responsables del transporte. */
export function PanelInvestigaciones() {
  const [estado, setEstado] = useState<'PENDIENTE' | 'RESUELTAS' | 'TODAS'>('PENDIENTE');
  const lista = useRecurso(`/inventario/traslados/investigaciones?estado=${estado}`, ListaInvestigaciones);
  const filas = lista.datos?.elementos ?? [];
  const conValor = filas.some((c) => c.valor !== undefined);
  const total = filas.reduce((t, c) => t + Number(c.valor ?? 0), 0);

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Inventario y Compras', href: '/inventario' }, { titulo: 'Traslados', href: '/inventario/traslados' }, { titulo: 'Investigaciones' }]} />
      <header>
        <h1 className="text-xl font-semibold text-nh-strong">Faltantes en investigación</h1>
        <p className="mt-0.5 text-[13px] text-nh-muted">Lo que no llegó en un traslado queda retenido a cargo del responsable del transporte hasta que gerencia lo resuelva (RF-10).</p>
      </header>

      <div role="tablist" aria-label="Estado" className="flex w-fit gap-1 rounded-md border border-nh-border bg-nh-surface p-1">
        {(
          [
            ['PENDIENTE', 'Pendientes'],
            ['RESUELTAS', 'Resueltas'],
            ['TODAS', 'Todas'],
          ] as const
        ).map(([v, e]) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={estado === v}
            onClick={() => setEstado(v)}
            className={cn('rounded px-2.5 py-1 text-[12px] transition-colors', estado === v ? 'bg-nh-primary text-white' : 'text-nh-muted hover:bg-white/5 hover:text-nh-strong')}
          >
            {e}
          </button>
        ))}
      </div>

      <KpiRow items={[{ etiqueta: 'Faltantes', valor: formatoEntero(filas.length) }, ...(conValor ? [{ etiqueta: 'Valor al costo', valor: formatoPesos(total) }] : [])]} />
      {lista.error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{lista.error}</Alerta>}

      <Card icono={<Search size={20} strokeWidth={1.75} />} titulo="Cuentas de investigación" descripcion="Se resuelven desde el detalle de cada traslado.">
        {lista.datos && filas.length === 0 && <p className="py-10 text-center text-[13px] text-nh-muted">Sin faltantes en este estado.</p>}
        {filas.length > 0 && (
          <div className="-mx-4 overflow-x-auto">
            <table className="w-full min-w-820px text-[12px] tabular-nums">
              <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                <tr>
                  <th scope="col" className={th}>Traslado</th>
                  <th scope="col" className={th}>Producto</th>
                  <th scope="col" className={cn(th, 'text-right')}>Faltante</th>
                  {conValor && <th scope="col" className={cn(th, 'text-right')}>Valor</th>}
                  <th scope="col" className={th}>Responsable</th>
                  <th scope="col" className={th}>Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-nh-border">
                {filas.map((c) => (
                  <tr key={c.id} className="text-nh-text">
                    <td className={td}>
                      <Link href={`/inventario/traslados/${c.traslado.id}`} className="font-mono font-semibold text-nh-primary-bright hover:underline">
                        {c.traslado.numero}
                      </Link>
                      <p className="font-mono text-[11px] text-nh-muted">{formatoFechaHora(c.creadoEn)}</p>
                    </td>
                    <td className={cn(td, 'max-w-280px')}>
                      <span className="font-mono font-semibold text-nh-strong">{c.producto.sku}</span>
                      <p className="truncate text-[11px] text-nh-muted">{c.producto.nombre}</p>
                    </td>
                    <td className={cn(td, 'whitespace-nowrap text-right font-mono text-nh-strong')}>
                      {formatoCantidadInv(c.cantidadBase)} {c.producto.unidadBase}
                    </td>
                    {conValor && <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>{formatoPesos(c.valor ?? '0')}</td>}
                    <td className={td}>{c.responsable.nombre}</td>
                    <td className={td}>
                      <Badge tono={ESTADOS_INVESTIGACION[c.estado].tono}>{ESTADOS_INVESTIGACION[c.estado].etiqueta}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}