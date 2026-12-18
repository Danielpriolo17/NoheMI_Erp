'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertTriangle, ArrowRight, Plus, RefreshCw, Search, Truck } from 'lucide-react';
import { type EstadoTraslado, ListaTraslados, ResumenTraslados } from '@nohemi/contracts';
import { Alerta, Badge, Boton, Card, IconButton, KpiRow, cn } from '@nohemi/ui';
import { Migas } from '@/components/comun/Migas';
import { useDiferido } from '@/hooks/useDiferido';
import { useRecurso } from '@/hooks/useRecurso';
import { formatoEntero, formatoPesos } from '@/lib/formato';
import { formatoFechaHora } from '@/lib/inventario';
import { useSesion } from '@/lib/sesion/SesionProvider';
import { ESTADOS_TRASLADO, tiempoLimite } from '@/lib/traslados';

const th = 'px-2 py-2 font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-middle first:pl-4 last:pr-4';
type Filtro = EstadoTraslado | 'VENCIDOS' | '';
const FILTROS: readonly { valor: Filtro; etiqueta: string }[] = [
  { valor: 'EN_TRANSITO', etiqueta: 'En tránsito' },
  { valor: 'VENCIDOS', etiqueta: 'Vencidos' },
  { valor: 'RECIBIDO_CON_DIFERENCIA', etiqueta: 'Con faltantes' },
  { valor: 'RECIBIDO', etiqueta: 'Recibidos' },
  { valor: 'ANULADO', etiqueta: 'Anulados' },
  { valor: '', etiqueta: 'Todos' },
];

/** RF-10 · Traslados entre bodegas y sucursales, con la mercancía en tránsito y los vencidos. */
export function PanelTraslados() {
  const router = useRouter();
  const parametros = useSearchParams();
  const { tienePermiso } = useSesion();
  const [q, setQ] = useState(() => parametros.get('q') ?? '');
  const [estado, setEstado] = useState<Filtro>(() => (parametros.get('estado') as Filtro | null) ?? 'EN_TRANSITO');
  const qDiferido = useDiferido(q.trim());
  const p = new URLSearchParams();
  if (qDiferido) p.set('q', qDiferido);
  if (estado) p.set('estado', estado);
  const lista = useRecurso(`/inventario/traslados?${p.toString()}`, ListaTraslados);
  const resumen = useRecurso('/inventario/traslados/resumen', ResumenTraslados);
  const filas = lista.datos?.elementos ?? [];
  const conValor = filas.some((t) => t.valor !== undefined);

  useEffect(() => {
    const u = new URLSearchParams();
    if (qDiferido) u.set('q', qDiferido);
    if (estado !== 'EN_TRANSITO') u.set('estado', estado);
    window.history.replaceState(null, '', u.size ? `?${u.toString()}` : window.location.pathname);
  }, [qDiferido, estado]);

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Inventario y Compras', href: '/inventario' }, { titulo: 'Traslados' }]} />
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold text-nh-strong">Traslados</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">La mercancía viaja por la bodega virtual «En tránsito» hasta que el destino la cuenta y confirma (RF-10).</p>
        </div>
        <IconButton
          etiqueta="Actualizar"
          onClick={() => {
            void lista.recargar();
            void resumen.recargar();
          }}
          disabled={lista.cargando}
          className="text-nh-text hover:bg-white/5"
        >
          <RefreshCw size={16} className={lista.cargando ? 'animate-spin' : undefined} />
        </IconButton>
        <Link href="/inventario/traslados/investigaciones" className="inline-flex">
          <Boton variante="secundario" icono={<Search size={15} />} tabIndex={-1}>
            Investigaciones{resumen.datos?.investigacionesPendientes ? ` (${resumen.datos.investigacionesPendientes})` : ''}
          </Boton>
        </Link>
        {tienePermiso('traslados:crear') && (
          <Link href="/inventario/traslados/nuevo" className="inline-flex">
            <Boton icono={<Plus size={15} />} tabIndex={-1}>
              Nuevo traslado
            </Boton>
          </Link>
        )}
      </header>

      {resumen.datos && (
        <KpiRow
          items={[
            { etiqueta: 'En tránsito', valor: formatoEntero(resumen.datos.enTransito) },
            { etiqueta: 'Vencidos sin confirmar', valor: formatoEntero(resumen.datos.vencidos) },
            { etiqueta: 'Faltantes en investigación', valor: formatoEntero(resumen.datos.investigacionesPendientes) },
          ]}
        />
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-64 flex-1">
          <label htmlFor="buscar-traslado" className="sr-only">
            Buscar traslado
          </label>
          <Search size={16} className="pointer-events-none absolute inset-y-0 left-3 my-auto text-nh-muted" aria-hidden />
          <input
            id="buscar-traslado"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Número, placa o SKU…"
            autoComplete="off"
            className="h-10 w-full rounded-md border border-nh-border bg-nh-canvas pl-9 pr-3 text-sm text-nh-strong outline-none placeholder:text-nh-muted/70 focus:border-nh-primary-bright focus:ring-1 focus:ring-nh-primary-bright"
          />
        </div>
        <div role="tablist" aria-label="Estado" className="flex flex-wrap gap-1 rounded-md border border-nh-border bg-nh-surface p-1">
          {FILTROS.map((f) => (
            <button
              key={f.valor || 'todos'}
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

      <Card icono={<Truck size={20} strokeWidth={1.75} />} titulo="Traslados" descripcion={lista.datos?.hayMas ? 'Se muestran los 100 más recientes: precise la búsqueda.' : undefined}>
        {lista.datos && filas.length === 0 && <p className="py-10 text-center text-[13px] text-nh-muted">No hay traslados con este filtro.</p>}
        {filas.length > 0 && (
          <div className={cn('-mx-4 overflow-x-auto', lista.cargando && 'opacity-70')}>
            <table className="w-full min-w-960px text-left text-[12px] tabular-nums">
              <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                <tr>
                  <th scope="col" className={th}>Traslado</th>
                  <th scope="col" className={th}>Origen → destino</th>
                  <th scope="col" className={th}>Responsable</th>
                  <th scope="col" className={th}>Despachado</th>
                  <th scope="col" className={th}>Confirmación</th>
                  {conValor && <th scope="col" className={cn(th, 'text-right')}>Valor</th>}
                  <th scope="col" className={th}>Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-nh-border">
                {filas.map((t) => {
                  const est = ESTADOS_TRASLADO[t.estado];
                  return (
                    <tr key={t.id} onClick={() => router.push(`/inventario/traslados/${t.id}`)} className="cursor-pointer text-nh-text hover:bg-white/0.03">
                      <td className={td}>
                        <Link href={`/inventario/traslados/${t.id}`} onClick={(e) => e.stopPropagation()} className="font-mono font-semibold text-nh-strong hover:underline">
                          {t.numero}
                        </Link>
                        <p className="text-[11px] text-nh-muted">
                          {t.lineas} producto{t.lineas === 1 ? '' : 's'}
                        </p>
                      </td>
                      <td className={cn(td, 'whitespace-nowrap')}>
                        <span className="font-mono">{t.origen.codigo}</span> <ArrowRight size={12} className="inline text-nh-muted" aria-hidden /> <span className="font-mono">{t.destino.codigo}</span>
                        <p className="text-[11px] text-nh-muted">
                          {t.origen.sucursal === t.destino.sucursal ? t.origen.sucursal : `${t.origen.sucursal} → ${t.destino.sucursal}`}
                        </p>
                      </td>
                      <td className={td}>{t.responsableTransporte}</td>
                      <td className={cn(td, 'whitespace-nowrap font-mono')}>{formatoFechaHora(t.despachadoEn)}</td>
                      <td className={cn(td, 'whitespace-nowrap')}>
                        {t.estado === 'EN_TRANSITO' ? (
                          <span className={t.vencido ? 'font-semibold text-nh-danger' : 'text-nh-muted'}>{tiempoLimite(t.limiteConfirmacion)}</span>
                        ) : t.recibidoEn ? (
                          <span className="font-mono">{formatoFechaHora(t.recibidoEn)}</span>
                        ) : (
                          '—'
                        )}
                      </td>
                      {conValor && <td className={cn(td, 'whitespace-nowrap text-right font-mono text-nh-strong')}>{t.valor ? formatoPesos(t.valor) : '—'}</td>}
                      <td className={td}>
                        <span className="flex flex-wrap gap-1">
                          <Badge tono={est.tono}>{est.etiqueta}</Badge>
                          {t.vencido && <Badge tono="peligro">Vencido</Badge>}
                          {t.investigacionesPendientes > 0 && <Badge tono="alerta">{t.investigacionesPendientes} en investigación</Badge>}
                        </span>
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