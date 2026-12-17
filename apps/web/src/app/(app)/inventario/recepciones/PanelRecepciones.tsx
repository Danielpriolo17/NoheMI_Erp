'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertTriangle, EyeOff, PackageCheck, RefreshCw, Search } from 'lucide-react';
import { type EstadoRecepcion, ListaRecepciones } from '@nohemi/contracts';
import { Alerta, Badge, Card, IconButton, cn } from '@nohemi/ui';
import { Migas } from '@/components/comun/Migas';
import { useDiferido } from '@/hooks/useDiferido';
import { useRecurso } from '@/hooks/useRecurso';
import { ESTADOS_RECEPCION, fechaOc } from '@/lib/compras';
import { formatoPesos } from '@/lib/formato';
import { useSesion } from '@/lib/sesion/SesionProvider';

const th = 'px-2 py-2 font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-middle first:pl-4 last:pr-4';
const FILTROS: readonly { valor: EstadoRecepcion | ''; etiqueta: string }[] = [
  { valor: 'PENDIENTE_APROBACION', etiqueta: 'Por aprobar' },
  { valor: 'APROBADA', etiqueta: 'Aprobadas' },
  { valor: 'RECHAZADA', etiqueta: 'Rechazadas' },
  { valor: '', etiqueta: 'Todas' },
];

/** RF-08 · Recepciones de mercancía y actas de discrepancia por aprobar. */
export function PanelRecepciones() {
  const router = useRouter();
  const parametros = useSearchParams();
  const { tienePermiso } = useSesion();
  const [q, setQ] = useState(() => parametros.get('q') ?? '');
  const [estado, setEstado] = useState<EstadoRecepcion | ''>(() => (parametros.get('estado') as EstadoRecepcion | null) ?? (tienePermiso('recepcion:aprobar') ? 'PENDIENTE_APROBACION' : ''));
  const qDiferido = useDiferido(q.trim());
  const p = new URLSearchParams();
  if (qDiferido) p.set('q', qDiferido);
  if (estado) p.set('estado', estado);
  const lista = useRecurso(`/compras/recepciones?${p.toString()}`, ListaRecepciones);
  const filas = lista.datos?.elementos ?? [];
  const ciega = lista.datos?.ciega ?? false;
  const conTotal = filas.some((x) => x.total !== undefined);

  useEffect(() => {
    const u = new URLSearchParams();
    if (qDiferido) u.set('q', qDiferido);
    if (estado) u.set('estado', estado);
    window.history.replaceState(null, '', u.size ? `?${u.toString()}` : window.location.pathname);
  }, [qDiferido, estado]);

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Inventario y Compras', href: '/inventario' }, { titulo: 'Recepciones' }]} />
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold text-nh-strong">Recepciones de mercancía</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">
            {ciega
              ? 'Sus conteos registrados. Las diferencias las revisa un gerente.'
              : 'Conteos ciegos contra la OC. Las que tienen diferencias o flete esperan su aprobación para entrar al inventario y causarse en CxP (RF-08).'}
          </p>
        </div>
        <IconButton etiqueta="Actualizar" onClick={() => void lista.recargar()} disabled={lista.cargando} className="text-nh-text hover:bg-white/5">
          <RefreshCw size={16} className={lista.cargando ? 'animate-spin' : undefined} />
        </IconButton>
      </header>

      {ciega && (
        <Alerta tono="info" icono={<EyeOff size={15} />}>
          Para recibir mercancía, abra la orden en Órdenes de compra y pulse «Recibir mercancía».
        </Alerta>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-64 flex-1">
          <label htmlFor="buscar-recepcion" className="sr-only">
            Buscar recepción
          </label>
          <Search size={16} className="pointer-events-none absolute inset-y-0 left-3 my-auto text-nh-muted" aria-hidden />
          <input
            id="buscar-recepcion"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Recepción, OC, factura o proveedor…"
            autoComplete="off"
            className="h-10 w-full rounded-md border border-nh-border bg-nh-canvas pl-9 pr-3 text-sm text-nh-strong outline-none placeholder:text-nh-muted/70 focus:border-nh-primary-bright focus:ring-1 focus:ring-nh-primary-bright"
          />
        </div>
        <div role="tablist" aria-label="Estado" className="flex flex-wrap gap-1 rounded-md border border-nh-border bg-nh-surface p-1">
          {FILTROS.map((f) => (
            <button
              key={f.valor || 'todas'}
              type="button"
              role="tab"
              aria-selected={estado === f.valor}
              onClick={() => setEstado(f.valor)}
              className={cn('rounded px-2.5 py-1 text-[12px] transition-colors', estado === f.valor ? 'bg-nh-primary text-white' : 'text-nh-muted hover:bg-white/5 hover:text-nh-strong')}
            >
              {f.etiqueta}
            </button>
          ))}
        </div>
      </div>

      {lista.error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{lista.error}</Alerta>}

      <Card icono={<PackageCheck size={20} strokeWidth={1.75} />} titulo="Recepciones" descripcion={lista.datos?.hayMas ? 'Se muestran las 100 más recientes: precise la búsqueda.' : undefined}>
        {lista.datos && filas.length === 0 && <p className="py-10 text-center text-[13px] text-nh-muted">No hay recepciones con este filtro.</p>}
        {filas.length > 0 && (
          <div className={cn('-mx-4 overflow-x-auto', lista.cargando && 'opacity-70')}>
            <table className="w-full min-w-900px text-left text-[12px] tabular-nums">
              <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                <tr>
                  <th scope="col" className={th}>Recepción</th>
                  <th scope="col" className={th}>Orden · proveedor</th>
                  <th scope="col" className={th}>Factura</th>
                  <th scope="col" className={th}>Bodega</th>
                  <th scope="col" className={th}>Fecha</th>
                  {!ciega && <th scope="col" className={cn(th, 'text-right')}>Discrepancias</th>}
                  {conTotal && <th scope="col" className={cn(th, 'text-right')}>Causado</th>}
                  <th scope="col" className={th}>Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-nh-border">
                {filas.map((r) => {
                  const est = ESTADOS_RECEPCION[r.estado];
                  return (
                    <tr key={r.id} onClick={() => router.push(`/inventario/recepciones/${r.id}`)} className="cursor-pointer text-nh-text hover:bg-white/0.03">
                      <td className={td}>
                        <Link href={`/inventario/recepciones/${r.id}`} onClick={(e) => e.stopPropagation()} className="font-mono font-semibold text-nh-strong hover:underline">
                          {r.numero}
                        </Link>
                        <p className="text-[11px] text-nh-muted">{r.recibidoPor}</p>
                      </td>
                      <td className={cn(td, 'max-w-280px')}>
                        <p className="font-mono text-nh-strong">{r.ordenCompra.numero}</p>
                        <p className="truncate text-[11px] text-nh-muted">{r.proveedor.razonSocial}</p>
                      </td>
                      <td className={cn(td, 'font-mono')}>{r.facturaNumero ?? '—'}</td>
                      <td className={cn(td, 'whitespace-nowrap')}>
                        {r.bodega.nombre} <span className="font-mono text-[11px] text-nh-muted">{r.bodega.codigo}</span>
                      </td>
                      <td className={cn(td, 'whitespace-nowrap font-mono')}>{fechaOc(r.fechaContable)}</td>
                      {!ciega && <td className={cn(td, 'text-right font-mono', (r.discrepancias ?? 0) > 0 && 'text-nh-warning')}>{r.discrepancias || '—'}</td>}
                      {conTotal && <td className={cn(td, 'whitespace-nowrap text-right font-mono text-nh-strong')}>{r.total ? formatoPesos(r.total) : '—'}</td>}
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