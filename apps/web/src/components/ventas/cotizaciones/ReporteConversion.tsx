'use client';

import { useState } from 'react';
import { AlertTriangle, BarChart3 } from 'lucide-react';
import { FiltroReporteConversion, ReporteConversion as EsquemaReporte } from '@nohemi/contracts';
import { Alerta, Campo, Card, Casilla, KpiRow, cn } from '@nohemi/ui';
import { Migas } from '@/components/comun/Migas';
import { useRecurso } from '@/hooks/useRecurso';
import { formatoPesos } from '@/lib/formato';

const th = 'px-2 py-2 font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-middle first:pl-4 last:pr-4';
const hoyLocal = () => new Date().toLocaleDateString('en-CA');
const primeroDelMes = () => `${hoyLocal().slice(0, 8)}01`;

/** Barra horizontal de una tasa (0–100 %), con el valor siempre escrito al lado. */
function Tasa({ valor }: { valor: string }) {
  const v = Math.min(100, Math.max(0, Number(valor)));
  return (
    <div className="flex items-center justify-end gap-2">
      <div className="h-1.5 w-20 overflow-hidden rounded-full bg-nh-border" aria-hidden>
        <div className="h-full rounded-full bg-nh-primary-bright" style={{ width: `${v}%` }} />
      </div>
      <span className="w-16 whitespace-nowrap text-right font-mono">{valor} %</span>
    </div>
  );
}

/**
 * RF-13 · Tasa de conversión por vendedor: de las cotizaciones emitidas en el periodo (sin las
 * anuladas), cuántas llegaron a preventa y qué parte del valor cotizado se convirtió.
 */
export function ReporteConversion() {
  const [desde, setDesde] = useState(primeroDelMes);
  const [hasta, setHasta] = useState(hoyLocal);
  const [inactivos, setInactivos] = useState(false);
  const filtro = FiltroReporteConversion.safeParse({ desde, hasta });
  const r = useRecurso(filtro.success ? `/ventas/cotizaciones/reporte-conversion?desde=${desde}&hasta=${hasta}&inactivos=${inactivos}` : null, EsquemaReporte);
  const t = r.datos?.totales;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Ventas y POS', href: '/ventas' }, { titulo: 'Cotizaciones', href: '/ventas/cotizaciones' }, { titulo: 'Tasa de conversión' }]} />
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold text-nh-strong">Tasa de conversión por vendedor</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">Cotizaciones emitidas en el periodo y cuántas llegaron a preventa, en cantidad y en valor.</p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <Campo etiqueta="Desde" type="date" value={desde} onChange={(e) => setDesde(e.target.value)} className="w-40" />
          <Campo etiqueta="Hasta" type="date" value={hasta} error={filtro.success ? undefined : 'Rango inválido'} onChange={(e) => setHasta(e.target.value)} className="w-40" />
          <Casilla etiqueta="Incluir vendedores inactivos" checked={inactivos} onChange={(e) => setInactivos(e.target.checked)} className="pb-2" />
        </div>
      </header>
      {r.error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{r.error}</Alerta>}
      {t && (
        <KpiRow
          items={[
            { etiqueta: 'Emitidas', valor: String(t.emitidas) },
            { etiqueta: 'Con conversión', valor: String(t.convertidas + t.parciales) },
            { etiqueta: 'Tasa', valor: `${t.tasaPct} %` },
            { etiqueta: 'Valor convertido', valor: formatoPesos(t.valorConvertido) },
          ]}
        />
      )}
      <Card icono={<BarChart3 size={20} strokeWidth={1.75} />} titulo="Por vendedor" descripcion="Tasa = cotizaciones con alguna conversión ÷ emitidas sin anuladas.">
        {r.datos && r.datos.filas.length === 0 && <p className="py-10 text-center text-[13px] text-nh-muted">No hay cotizaciones emitidas en el periodo.</p>}
        {r.datos && r.datos.filas.length > 0 && (
          <div className={cn('-mx-4 overflow-x-auto', r.cargando && 'opacity-70')}>
            <table className="w-full min-w-880px text-left text-[12px] tabular-nums">
              <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                <tr>
                  <th scope="col" className={th}>Vendedor</th>
                  <th scope="col" className={cn(th, 'text-right')}>Emitidas</th>
                  <th scope="col" className={cn(th, 'text-right')}>Convertidas</th>
                  <th scope="col" className={cn(th, 'text-right')}>En parte</th>
                  <th scope="col" className={cn(th, 'text-right')}>Vencidas</th>
                  <th scope="col" className={cn(th, 'text-right')}>Anuladas</th>
                  <th scope="col" className={cn(th, 'text-right')}>Valor cotizado</th>
                  <th scope="col" className={cn(th, 'text-right')}>Tasa</th>
                  <th scope="col" className={cn(th, 'text-right')}>Tasa en valor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-nh-border">
                {r.datos.filas.map((f) => (
                  <tr key={f.vendedor.id} className="text-nh-text">
                    <td className={cn(td, 'font-medium text-nh-strong')}>{f.vendedor.nombre}</td>
                    <td className={cn(td, 'text-right font-mono')}>{f.emitidas}</td>
                    <td className={cn(td, 'text-right font-mono')}>{f.convertidas}</td>
                    <td className={cn(td, 'text-right font-mono')}>{f.parciales}</td>
                    <td className={cn(td, 'text-right font-mono')}>{f.vencidas}</td>
                    <td className={cn(td, 'text-right font-mono')}>{f.anuladas}</td>
                    <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>{formatoPesos(f.valorCotizado)}</td>
                    <td className={td}>
                      <Tasa valor={f.tasaPct} />
                    </td>
                    <td className={td}>
                      <Tasa valor={f.tasaValorPct} />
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