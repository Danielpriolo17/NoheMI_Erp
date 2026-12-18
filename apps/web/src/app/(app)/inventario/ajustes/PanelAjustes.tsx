'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, ChevronLeft, ChevronRight, ClipboardList, Plus, RefreshCw } from 'lucide-react';
import { type EstadoAjuste, ListaAjustes, ListaBodegas, NOMBRES_MOTIVO_AJUSTE } from '@nohemi/contracts';
import { Alerta, Badge, Boton, Card, IconButton, Selector, cn } from '@nohemi/ui';
import { Migas } from '@/components/comun/Migas';
import { useRecurso } from '@/hooks/useRecurso';
import { formatoPesos } from '@/lib/formato';
import { ESTADOS_AJUSTE, formatoFechaHora } from '@/lib/inventario';
import { useSesion } from '@/lib/sesion/SesionProvider';

const th = 'px-2 py-2 font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-top first:pl-4 last:pr-4';
const POR_PAGINA = 50;
const FILTROS: readonly { valor: EstadoAjuste | ''; etiqueta: string }[] = [
  { valor: 'PENDIENTE', etiqueta: 'Pendientes' },
  { valor: 'APROBADO', etiqueta: 'Aprobados' },
  { valor: 'RECHAZADO', etiqueta: 'Rechazados' },
  { valor: 'ANULADO', etiqueta: 'Anulados' },
  { valor: '', etiqueta: 'Todos' },
];

/** RF-11 · Bandeja de ajustes: quien aprueba ve todos; quien propone, los suyos. */
export function PanelAjustes() {
  const router = useRouter();
  const { tienePermiso } = useSesion();
  const [estado, setEstado] = useState<EstadoAjuste | ''>('PENDIENTE');
  const [bodegaId, setBodegaId] = useState('');
  const [desde, setDesde] = useState(0);
  const bodegas = useRecurso('/inventario/bodegas', ListaBodegas);
  const ruta = useMemo(() => {
    const p = new URLSearchParams({ limite: String(POR_PAGINA), desde: String(desde) });
    if (estado) p.set('estado', estado);
    if (bodegaId) p.set('bodegaId', bodegaId);
    return `/inventario/ajustes?${p.toString()}`;
  }, [estado, bodegaId, desde]);
  const ajustes = useRecurso(ruta, ListaAjustes);
  const filas = ajustes.datos?.elementos ?? [];
  const aprueba = tienePermiso('ajustes:aprobar');
  const conValor = filas.some((a) => a.valorTotal !== undefined);

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Inventario y Compras', href: '/inventario' }, { titulo: 'Ajustes de inventario' }]} />
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold text-nh-strong">Ajustes de inventario</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">
            {aprueba ? 'Propuestas por aprobar y su historial. Quien propone un ajuste no puede aprobarlo.' : 'Sus propuestas de ajuste y en qué quedaron.'}
          </p>
        </div>
        <IconButton etiqueta="Actualizar" onClick={() => void ajustes.recargar()} disabled={ajustes.cargando} className="text-nh-text hover:bg-white/5">
          <RefreshCw size={16} className={ajustes.cargando ? 'animate-spin' : undefined} />
        </IconButton>
        {tienePermiso('ajustes:crear') && (
          <Link href="/inventario/ajustes/nuevo" className="inline-flex">
            <Boton icono={<Plus size={15} />} tabIndex={-1}>
              Proponer ajuste
            </Boton>
          </Link>
        )}
      </header>

      <div className="flex flex-wrap items-end gap-3">
        <div role="tablist" aria-label="Estado" className="flex rounded-md border border-nh-border bg-nh-canvas p-0.5">
          {FILTROS.map((f) => (
            <button
              key={f.etiqueta}
              type="button"
              role="tab"
              aria-selected={estado === f.valor}
              onClick={() => {
                setEstado(f.valor);
                setDesde(0);
              }}
              className={cn('h-8 rounded px-3 text-[13px]', estado === f.valor ? 'bg-nh-primary text-white' : 'text-nh-text hover:bg-white/5')}
            >
              {f.etiqueta}
            </button>
          ))}
        </div>
        <Selector
          etiqueta="Bodega"
          className="w-64 [&_label]:sr-only"
          vacia="Todas las bodegas"
          opciones={(bodegas.datos ?? []).filter((b) => !b.esVirtual).map((b) => ({ valor: b.id, etiqueta: `${b.sucursal} · ${b.nombre}` }))}
          value={bodegaId}
          onChange={(e) => {
            setBodegaId(e.target.value);
            setDesde(0);
          }}
        />
      </div>

      {ajustes.error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{ajustes.error}</Alerta>}

      <Card icono={<ClipboardList size={20} strokeWidth={1.75} />} titulo={`${filas.length}${ajustes.datos?.hayMas ? '+' : ''} ajuste${filas.length === 1 ? '' : 's'}`}>
        {ajustes.datos && filas.length === 0 && <p className="py-8 text-center text-[13px] text-nh-muted">No hay ajustes {estado ? ESTADOS_AJUSTE[estado].etiqueta.toLowerCase() + 's' : ''}.</p>}
        {filas.length > 0 && (
          <div className="-mx-4 overflow-x-auto">
            <table className="w-full min-w-900px text-left text-[12px] tabular-nums">
              <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                <tr>
                  <th scope="col" className={th}>Número</th>
                  <th scope="col" className={th}>Fecha</th>
                  <th scope="col" className={th}>Bodega</th>
                  <th scope="col" className={th}>Motivo</th>
                  <th scope="col" className={cn(th, 'text-right')}>Líneas</th>
                  {conValor && <th scope="col" className={cn(th, 'text-right')}>Impacto</th>}
                  <th scope="col" className={th}>Propuso</th>
                  <th scope="col" className={th}>Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-nh-border">
                {filas.map((a) => (
                  <tr key={a.id} onClick={() => router.push(`/inventario/ajustes/${a.id}`)} className="cursor-pointer text-nh-text hover:bg-white/0.03">
                    <td className={cn(td, 'font-mono font-semibold text-nh-strong')}>
                      <Link href={`/inventario/ajustes/${a.id}`} onClick={(e) => e.stopPropagation()} className="hover:underline">
                        {a.numero}
                      </Link>
                    </td>
                    <td className={cn(td, 'whitespace-nowrap font-mono')}>{formatoFechaHora(a.creadoEn)}</td>
                    <td className={cn(td, 'whitespace-nowrap')}>{a.bodega.nombre}</td>
                    <td className={td}>
                      {NOMBRES_MOTIVO_AJUSTE[a.motivo]}
                      <p className="max-w-280px truncate text-[11px] text-nh-muted">{a.justificacion}</p>
                    </td>
                    <td className={cn(td, 'text-right font-mono')}>{a.lineas}</td>
                    {conValor && (
                      <td className={cn(td, 'whitespace-nowrap text-right font-mono', Number(a.valorTotal) < 0 ? 'text-nh-danger' : 'text-nh-success')}>
                        {a.valorTotal ? formatoPesos(a.valorTotal) : <span className="text-nh-muted">Por valorizar</span>}
                      </td>
                    )}
                    <td className={cn(td, 'max-w-160px truncate')}>{a.solicitadoPor.nombre}</td>
                    <td className={td}>
                      <Badge tono={ESTADOS_AJUSTE[a.estado].tono}>{ESTADOS_AJUSTE[a.estado].etiqueta}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {(desde > 0 || ajustes.datos?.hayMas) && (
          <div className="flex justify-end gap-2 pt-3">
            <Boton variante="secundario" icono={<ChevronLeft size={15} />} disabled={desde === 0} onClick={() => setDesde(Math.max(0, desde - POR_PAGINA))}>
              Anterior
            </Boton>
            <Boton variante="secundario" disabled={!ajustes.datos?.hayMas} onClick={() => setDesde(desde + POR_PAGINA)}>
              Siguiente <ChevronRight size={15} />
            </Boton>
          </div>
        )}
      </Card>
    </div>
  );
}