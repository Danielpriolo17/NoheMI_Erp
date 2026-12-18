'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, BarChart3, ClipboardCheck } from 'lucide-react';
import { InformeIra, ListaBodegas } from '@nohemi/contracts';
import { Alerta, Badge, Campo, Card, KpiRow, Selector, cn } from '@nohemi/ui';
import { Migas } from '@/components/comun/Migas';
import { useRecurso } from '@/hooks/useRecurso';
import { formatoPorcentaje } from '@/lib/catalogo';
import { TONO_CLASE } from '@/lib/conteos';
import { formatoEntero, formatoPesos } from '@/lib/formato';
import { formatoFechaHora } from '@/lib/inventario';

const th = 'px-2 py-2 text-left font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-middle first:pl-4 last:pr-4';
const hoy = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
const NOMBRE_CLASE = { A: 'Clase A', B: 'Clase B', C: 'Clase C', SIN_CLASE: 'Sin clasificar' } as const;

/**
 * RF-11 · Informe comparativo de exactitud del inventario (IRA): porcentaje de productos cuyo
 * conteo final quedó dentro de la tolerancia, por clase ABC, con la valorización de las diferencias.
 */
export function InformeExactitud() {
  const [hasta, setHasta] = useState(hoy);
  const [desde, setDesde] = useState(() => `${hoy().slice(0, 8)}01`);
  const [bodegaId, setBodegaId] = useState('');
  const bodegas = useRecurso('/inventario/bodegas', ListaBodegas);
  const p = new URLSearchParams({ desde, hasta });
  if (bodegaId) p.set('bodegaId', bodegaId);
  const informe = useRecurso(desde && hasta ? `/inventario/conteos/informe?${p.toString()}` : null, InformeIra);
  const r = informe.datos;
  const conValor = r?.valorNeto !== undefined;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Migas
        items={[
          { titulo: 'Inicio', href: '/' },
          { titulo: 'Inventario y Compras', href: '/inventario' },
          { titulo: 'Conteos cíclicos', href: '/inventario/conteos' },
          { titulo: 'Exactitud (IRA)' },
        ]}
      />
      <header>
        <h1 className="text-xl font-semibold text-nh-strong">Exactitud del inventario (IRA)</h1>
        <p className="mt-0.5 text-[13px] text-nh-muted">Productos cuyo conteo final quedó dentro de la tolerancia de su categoría, sobre los conteos aprobados del periodo.</p>
      </header>

      <div className="flex flex-wrap items-end gap-3">
        <Campo etiqueta="Desde" type="date" value={desde} max={hasta} onChange={(e) => setDesde(e.target.value)} className="w-44" />
        <Campo etiqueta="Hasta" type="date" value={hasta} min={desde} onChange={(e) => setHasta(e.target.value)} className="w-44" />
        <Selector
          etiqueta="Bodega"
          className="w-64"
          value={bodegaId}
          vacia="Todas"
          onChange={(e) => setBodegaId(e.target.value)}
          opciones={(bodegas.datos ?? []).filter((b) => !b.esVirtual).map((b) => ({ valor: b.id, etiqueta: `${b.sucursal} · ${b.nombre}` }))}
        />
      </div>

      {informe.error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{informe.error}</Alerta>}
      {r && (
        <>
          <KpiRow
            items={[
              { etiqueta: 'IRA', valor: r.ira === null ? '—' : formatoPorcentaje(r.ira) },
              { etiqueta: 'Conteos aprobados', valor: formatoEntero(r.conteos) },
              { etiqueta: 'Productos contados', valor: formatoEntero(r.lineas) },
              { etiqueta: 'Dentro de tolerancia', valor: formatoEntero(r.exactas) },
              ...(conValor
                ? [
                    { etiqueta: 'Sobrantes', valor: formatoPesos(r.valorSobrantes ?? '0') },
                    { etiqueta: 'Faltantes', valor: formatoPesos(r.valorFaltantes ?? '0') },
                    { etiqueta: 'Neto', valor: formatoPesos(r.valorNeto ?? '0') },
                  ]
                : []),
            ]}
          />

          <Card icono={<BarChart3 size={20} strokeWidth={1.75} />} titulo="Exactitud por clase ABC" descripcion="Los productos A (alto valor y rotación) son los que más importa tener exactos.">
            {r.porClase.length === 0 ? (
              <p className="py-6 text-center text-[13px] text-nh-muted">Sin conteos aprobados en el periodo.</p>
            ) : (
              <div className="-mx-4 overflow-x-auto">
                <table className="w-full min-w-560px text-[12px] tabular-nums">
                  <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                    <tr>
                      <th scope="col" className={th}>Clase</th>
                      <th scope="col" className={cn(th, 'text-right')}>Contados</th>
                      <th scope="col" className={cn(th, 'text-right')}>Exactos</th>
                      <th scope="col" className={cn(th, 'w-1/2')}>IRA</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-nh-border">
                    {r.porClase.map((c) => (
                      <tr key={c.clase} className="text-nh-text">
                        <td className={td}>{c.clase === 'SIN_CLASE' ? <span className="text-nh-muted">{NOMBRE_CLASE.SIN_CLASE}</span> : <Badge tono={TONO_CLASE[c.clase]}>{NOMBRE_CLASE[c.clase]}</Badge>}</td>
                        <td className={cn(td, 'text-right font-mono')}>{formatoEntero(c.lineas)}</td>
                        <td className={cn(td, 'text-right font-mono')}>{formatoEntero(c.exactas)}</td>
                        <td className={td}>
                          <div className="flex items-center gap-3" title={`${c.exactas} de ${c.lineas} dentro de tolerancia`}>
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-nh-canvas" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Number(c.ira ?? 0)} aria-label={`IRA ${NOMBRE_CLASE[c.clase]}`}>
                              <div className="h-full rounded-full bg-nh-primary-bright" style={{ width: `${Number(c.ira ?? 0)}%` }} />
                            </div>
                            <span className="w-16 text-right font-mono text-nh-strong">{c.ira === null ? '—' : formatoPorcentaje(c.ira)}</span>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card icono={<ClipboardCheck size={20} strokeWidth={1.75} />} titulo="Conteos aprobados del periodo">
            {r.filas.length === 0 ? (
              <p className="py-6 text-center text-[13px] text-nh-muted">Sin conteos aprobados.</p>
            ) : (
              <div className="-mx-4 overflow-x-auto">
                <table className="w-full min-w-760px text-[12px] tabular-nums">
                  <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                    <tr>
                      <th scope="col" className={th}>Conteo</th>
                      <th scope="col" className={th}>Bodega</th>
                      <th scope="col" className={th}>Alcance</th>
                      <th scope="col" className={th}>Aprobado</th>
                      <th scope="col" className={cn(th, 'text-right')}>Productos</th>
                      <th scope="col" className={cn(th, 'text-right')}>IRA</th>
                      {conValor && <th scope="col" className={cn(th, 'text-right')}>Neto</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-nh-border">
                    {r.filas.map((c) => (
                      <tr key={c.id} className="text-nh-text">
                        <td className={td}>
                          <Link href={`/inventario/conteos/${c.id}`} className="font-mono font-semibold text-nh-primary-bright hover:underline">
                            {c.numero}
                          </Link>
                          {c.urgente && (
                            <Badge tono="peligro" className="ml-1.5">
                              Urgente
                            </Badge>
                          )}
                        </td>
                        <td className={td}>{c.bodega.nombre}</td>
                        <td className={cn(td, 'max-w-240px truncate')}>{c.alcance}</td>
                        <td className={cn(td, 'whitespace-nowrap font-mono')}>{c.aprobadoEn ? formatoFechaHora(c.aprobadoEn) : '—'}</td>
                        <td className={cn(td, 'text-right font-mono')}>{formatoEntero(c.lineas)}</td>
                        <td className={cn(td, 'text-right font-mono')}>{c.ira === null ? '—' : formatoPorcentaje(c.ira)}</td>
                        {conValor && (
                          <td className={cn(td, 'whitespace-nowrap text-right font-mono', Number(c.valorNeto ?? 0) < 0 ? 'text-nh-danger' : 'text-nh-strong')}>
                            {c.valorNeto == null ? '—' : formatoPesos(c.valorNeto)}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}