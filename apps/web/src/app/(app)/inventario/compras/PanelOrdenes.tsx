'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertTriangle, EyeOff, FileText, Plus, RefreshCw, Search, Truck } from 'lucide-react';
import { type EstadoOrdenCompra, ListaOrdenesCompra, ListaProveedores } from '@nohemi/contracts';
import { Alerta, Badge, Boton, Card, IconButton, Selector, cn } from '@nohemi/ui';
import { Migas } from '@/components/comun/Migas';
import { useDiferido } from '@/hooks/useDiferido';
import { useRecurso } from '@/hooks/useRecurso';
import { ESTADOS_OC, fechaOc } from '@/lib/compras';
import { formatoPesos } from '@/lib/formato';
import { formatoCantidadInv } from '@/lib/inventario';
import { useSesion } from '@/lib/sesion/SesionProvider';

const th = 'px-2 py-2 font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-middle first:pl-4 last:pr-4';
const FILTROS: readonly { valor: EstadoOrdenCompra | 'PENDIENTES' | ''; etiqueta: string }[] = [
  { valor: 'PENDIENTES', etiqueta: 'Por recibir' },
  { valor: 'BORRADOR', etiqueta: 'Borradores' },
  { valor: 'RECIBIDA', etiqueta: 'Recibidas' },
  { valor: 'CERRADA', etiqueta: 'Cerradas' },
  { valor: 'ANULADA', etiqueta: 'Anuladas' },
  { valor: '', etiqueta: 'Todas' },
];

/** RF-08 · Bandeja de órdenes de compra. El bodeguero la ve a ciegas: solo lo que debe recibir. */
export function PanelOrdenes() {
  const router = useRouter();
  const parametros = useSearchParams();
  const { tienePermiso } = useSesion();
  const [q, setQ] = useState(() => parametros.get('q') ?? '');
  const [estado, setEstado] = useState<EstadoOrdenCompra | 'PENDIENTES' | ''>(() => (parametros.get('estado') as EstadoOrdenCompra | null) ?? 'PENDIENTES');
  const [proveedorId, setProveedorId] = useState(() => parametros.get('proveedor') ?? '');
  const qDiferido = useDiferido(q.trim());
  const proveedores = useRecurso(tienePermiso('compras:crear') || tienePermiso('compras:aprobar') ? '/compras/proveedores?estado=TODOS' : null, ListaProveedores);

  const p = new URLSearchParams();
  if (qDiferido) p.set('q', qDiferido);
  if (estado) p.set('estado', estado);
  if (proveedorId) p.set('proveedorId', proveedorId);
  const ordenes = useRecurso(`/compras/ordenes?${p.toString()}`, ListaOrdenesCompra);
  const filas = ordenes.datos?.elementos ?? [];
  const ciega = ordenes.datos?.ciega ?? false;
  const conTotal = filas.some((o) => o.total !== undefined);

  useEffect(() => {
    const u = new URLSearchParams();
    if (qDiferido) u.set('q', qDiferido);
    if (estado !== 'PENDIENTES') u.set('estado', estado);
    if (proveedorId) u.set('proveedor', proveedorId);
    window.history.replaceState(null, '', u.size ? `?${u.toString()}` : window.location.pathname);
  }, [qDiferido, estado, proveedorId]);

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Inventario y Compras', href: '/inventario' }, { titulo: 'Órdenes de compra' }]} />
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold text-nh-strong">Órdenes de compra</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">
            {ciega ? 'Mercancía que llegará a sus bodegas. Se recibe contando: no se muestran cantidades pedidas ni costos.' : 'Borrador → aprobación por otro gerente → recepción ciega en bodega (RF-08).'}
          </p>
        </div>
        <IconButton etiqueta="Actualizar" onClick={() => void ordenes.recargar()} disabled={ordenes.cargando} className="text-nh-text hover:bg-white/5">
          <RefreshCw size={16} className={ordenes.cargando ? 'animate-spin' : undefined} />
        </IconButton>
        {tienePermiso('compras:crear') && (
          <Link href="/inventario/compras/nueva" className="inline-flex">
            <Boton icono={<Plus size={15} />} tabIndex={-1}>
              Nueva orden
            </Boton>
          </Link>
        )}
      </header>

      {ciega && (
        <Alerta tono="info" icono={<EyeOff size={15} />}>
          Vista de recepción ciega (CB-07): usted cuenta lo que llega y el sistema lo compara con lo pedido.
        </Alerta>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-64 flex-1">
          <label htmlFor="buscar-oc" className="sr-only">
            Buscar orden
          </label>
          <Search size={16} className="pointer-events-none absolute inset-y-0 left-3 my-auto text-nh-muted" aria-hidden />
          <input
            id="buscar-oc"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Número de OC, proveedor o NIT…"
            autoComplete="off"
            className="h-10 w-full rounded-md border border-nh-border bg-nh-canvas pl-9 pr-3 text-sm text-nh-strong outline-none placeholder:text-nh-muted/70 focus:border-nh-primary-bright focus:ring-1 focus:ring-nh-primary-bright"
          />
        </div>
        {proveedores.datos && (
          <Selector
            etiqueta="Proveedor"
            className="w-72 [&_label]:sr-only"
            vacia="Todos los proveedores"
            opciones={proveedores.datos.elementos.map((x) => ({ valor: x.id, etiqueta: x.razonSocial }))}
            value={proveedorId}
            onChange={(e) => setProveedorId(e.target.value)}
          />
        )}
        {!ciega && (
          <div role="tablist" aria-label="Estado" className="flex flex-wrap gap-1 rounded-md border border-nh-border bg-nh-surface p-1">
            {FILTROS.map((f) => (
              <button
                key={f.valor || 'todas'}
                type="button"
                role="tab"
                aria-selected={estado === f.valor}
                onClick={() => setEstado(f.valor)}
                className={cn(
                  'rounded px-2.5 py-1 text-[12px] transition-colors',
                  estado === f.valor ? 'bg-nh-primary text-white' : 'text-nh-muted hover:bg-white/5 hover:text-nh-strong',
                )}
              >
                {f.etiqueta}
              </button>
            ))}
          </div>
        )}
      </div>

      {ordenes.error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{ordenes.error}</Alerta>}

      <Card icono={<FileText size={20} strokeWidth={1.75} />} titulo="Órdenes" descripcion={ordenes.datos?.hayMas ? 'Se muestran las 100 más recientes: precise la búsqueda.' : undefined}>
        {ordenes.datos && filas.length === 0 && (
          <p className="flex flex-col items-center gap-2 py-10 text-center text-[13px] text-nh-muted">
            <Truck size={26} strokeWidth={1.5} aria-hidden />
            {ciega ? 'No hay mercancía por recibir.' : 'No hay órdenes con este filtro.'}
          </p>
        )}
        {filas.length > 0 && (
          <div className={cn('-mx-4 overflow-x-auto', ordenes.cargando && 'opacity-70')}>
            <table className="w-full min-w-900px text-left text-[12px] tabular-nums">
              <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                <tr>
                  <th scope="col" className={th}>Orden</th>
                  <th scope="col" className={th}>Proveedor</th>
                  <th scope="col" className={th}>Recibe</th>
                  <th scope="col" className={th}>Fecha</th>
                  <th scope="col" className={th}>Entrega esperada</th>
                  <th scope="col" className={cn(th, 'text-right')}>Ítems</th>
                  {!ciega && <th scope="col" className={cn(th, 'w-32')}>Recibido</th>}
                  {conTotal && <th scope="col" className={cn(th, 'text-right')}>Total</th>}
                  <th scope="col" className={th}>Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-nh-border">
                {filas.map((o) => {
                  const est = ESTADOS_OC[o.estado];
                  const atrasada = o.fechaEsperada !== null && ['APROBADA', 'RECIBIDA_PARCIAL'].includes(o.estado) && o.fechaEsperada < new Date().toLocaleDateString('sv-SE');
                  return (
                    <tr key={o.id} onClick={() => router.push(`/inventario/compras/${o.id}`)} className="cursor-pointer text-nh-text hover:bg-white/0.03">
                      <td className={td}>
                        <Link href={`/inventario/compras/${o.id}`} onClick={(e) => e.stopPropagation()} className="font-mono font-semibold text-nh-strong hover:underline">
                          {o.numero}
                        </Link>
                        <p className="text-[11px] text-nh-muted">{o.creadaPor}</p>
                      </td>
                      <td className={cn(td, 'max-w-260px')}>
                        <p className="truncate text-nh-strong">{o.proveedor.razonSocial}</p>
                        <p className="font-mono text-[11px] text-nh-muted">{o.proveedor.identificacion}</p>
                      </td>
                      <td className={cn(td, 'whitespace-nowrap')}>
                        {o.bodega.nombre} <span className="font-mono text-[11px] text-nh-muted">{o.bodega.codigo}</span>
                      </td>
                      <td className={cn(td, 'whitespace-nowrap font-mono')}>{fechaOc(o.fecha)}</td>
                      <td className={cn(td, 'whitespace-nowrap font-mono', atrasada && 'text-nh-warning')}>
                        {fechaOc(o.fechaEsperada)}
                        {atrasada && <span className="ml-1 font-sans text-[11px]">atrasada</span>}
                      </td>
                      <td className={cn(td, 'text-right font-mono')}>{o.lineas}</td>
                      {!ciega && (
                        <td className={td}>
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-nh-border">
                              <div className="h-full rounded-full bg-nh-success" style={{ width: `${Number(o.avancePct ?? 0)}%` }} />
                            </div>
                            <span className="w-11 text-right font-mono text-[11px]">{formatoCantidadInv(o.avancePct ?? 0)} %</span>
                          </div>
                        </td>
                      )}
                      {conTotal && <td className={cn(td, 'whitespace-nowrap text-right font-mono text-nh-strong')}>{o.total ? formatoPesos(o.total) : '—'}</td>}
                      <td className={td}>
                        <Badge tono={est.tono}>{est.etiqueta}</Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}