'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AlertTriangle, FileBadge, Fingerprint, Search } from 'lucide-react';
import { type EstadoSerie, ListaSeries, NOMBRES_ESTADO_SERIE } from '@nohemi/contracts';
import { Alerta, Badge, Card, Selector, cn } from '@nohemi/ui';
import { Migas } from '@/components/comun/Migas';
import { useDiferido } from '@/hooks/useDiferido';
import { useRecurso } from '@/hooks/useRecurso';
import { rutaProducto } from '@/lib/catalogo';
import { TONO_ESTADO_SERIE, formatoFechaSimple } from '@/lib/inventario';

const th = 'px-2 py-2 font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-middle first:pl-4 last:pr-4';

/** RF-09 · Búsqueda por número de serie y acceso al certificado de trazabilidad. */
export function PanelSeries() {
  const parametros = useSearchParams();
  const productoId = parametros.get('producto') ?? '';
  const [q, setQ] = useState(() => parametros.get('q') ?? '');
  const [estado, setEstado] = useState(() => parametros.get('estado') ?? '');
  const qDiferido = useDiferido(q.trim());

  const p = new URLSearchParams();
  if (qDiferido) p.set('q', qDiferido);
  if (productoId) p.set('productoId', productoId);
  if (estado) p.set('estado', estado);
  const buscar = Boolean(qDiferido || productoId);
  const series = useRecurso(buscar ? `/inventario/series?${p.toString()}` : null, ListaSeries);

  useEffect(() => {
    const u = new URLSearchParams();
    if (qDiferido) u.set('q', qDiferido);
    if (productoId) u.set('producto', productoId);
    if (estado) u.set('estado', estado);
    window.history.replaceState(null, '', u.size ? `?${u.toString()}` : window.location.pathname);
  }, [qDiferido, productoId, estado]);

  const filas = buscar ? (series.datos?.elementos ?? []) : [];

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Inventario y Compras', href: '/inventario' }, { titulo: 'Números de serie' }]} />
      <header>
        <h1 className="text-xl font-semibold text-nh-strong">Números de serie</h1>
        <p className="mt-0.5 text-[13px] text-nh-muted">Ubique un equipo por su serie, vea dónde está y emita el certificado de trazabilidad para garantías (RF-09).</p>
      </header>

      <div className="grid gap-3 md:grid-cols-[1fr_auto]">
        <div className="relative">
          <label htmlFor="buscar-serie" className="sr-only">
            Número de serie
          </label>
          <Fingerprint size={16} className="pointer-events-none absolute inset-y-0 left-3 my-auto text-nh-muted" aria-hidden />
          <input
            id="buscar-serie"
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Escanee o escriba el número de serie (o su inicio)…"
            autoComplete="off"
            spellCheck={false}
            className="h-10 w-full rounded-md border border-nh-border bg-nh-canvas pl-9 pr-3 font-mono text-sm uppercase text-nh-strong outline-none placeholder:font-sans placeholder:normal-case placeholder:text-nh-muted/70 focus:border-nh-primary-bright focus:ring-1 focus:ring-nh-primary-bright"
          />
        </div>
        <Selector
          etiqueta="Estado"
          className="md:w-56 [&_label]:sr-only"
          vacia="Todos los estados"
          opciones={(Object.keys(NOMBRES_ESTADO_SERIE) as EstadoSerie[]).map((e) => ({ valor: e, etiqueta: NOMBRES_ESTADO_SERIE[e] }))}
          value={estado}
          onChange={(e) => setEstado(e.target.value)}
        />
      </div>

      {series.error && buscar && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{series.error}</Alerta>}

      <Card icono={<FileBadge size={20} strokeWidth={1.75} />} titulo="Resultados" descripcion={series.datos?.hayMas ? 'Se muestran las primeras 100: precise el número.' : undefined}>
        {!buscar && (
          <p className="flex flex-col items-center gap-2 py-10 text-center text-[13px] text-nh-muted">
            <Search size={26} strokeWidth={1.5} aria-hidden />
            Escriba al menos el inicio del número de serie.
          </p>
        )}
        {buscar && series.datos && filas.length === 0 && <p className="py-10 text-center text-[13px] text-nh-muted">No hay series que coincidan.</p>}
        {filas.length > 0 && (
          <div className={cn('-mx-4 overflow-x-auto', series.cargando && 'opacity-70')}>
            <table className="w-full min-w-760px text-left text-[12px] tabular-nums">
              <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                <tr>
                  <th scope="col" className={th}>Serie</th>
                  <th scope="col" className={th}>Producto</th>
                  <th scope="col" className={th}>Estado</th>
                  <th scope="col" className={th}>Ubicación</th>
                  <th scope="col" className={th}>Garantía hasta</th>
                  <th scope="col" className={th}><span className="sr-only">Certificado</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-nh-border">
                {filas.map((s) => (
                  <tr key={s.id} className="text-nh-text hover:bg-white/0.03">
                    <td className={cn(td, 'font-mono font-semibold text-nh-strong')}>{s.numero}</td>
                    <td className={cn(td, 'max-w-280px')}>
                      <Link href={rutaProducto(s.producto.id)} className="font-mono text-nh-strong hover:underline">
                        {s.producto.sku}
                      </Link>
                      <p className="truncate text-[11px] text-nh-muted">{s.producto.nombre}</p>
                    </td>
                    <td className={td}>
                      <Badge tono={TONO_ESTADO_SERIE[s.estado]}>{NOMBRES_ESTADO_SERIE[s.estado]}</Badge>
                    </td>
                    <td className={cn(td, 'whitespace-nowrap')}>
                      {s.bodega ? (
                        <>
                          {s.bodega.nombre} <span className="font-mono text-[11px] text-nh-muted">{s.bodega.codigo}</span>
                        </>
                      ) : (
                        <span className="text-nh-muted">Fuera de bodega</span>
                      )}
                    </td>
                    <td className={cn(td, 'whitespace-nowrap font-mono')}>
                      {s.garantiaHasta ? formatoFechaSimple(s.garantiaHasta) : <span className="font-sans text-nh-muted">{s.producto.garantiaDias > 0 ? 'Desde la venta' : 'Sin garantía'}</span>}
                    </td>
                    <td className={cn(td, 'text-right')}>
                      <a
                        href={`/imprimir/serie/${s.id}`}
                        target="_blank"
                        rel="noopener"
                        className="inline-flex items-center gap-1 whitespace-nowrap text-[12px] text-nh-primary-bright hover:underline"
                      >
                        <FileBadge size={13} aria-hidden /> Certificado
                      </a>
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