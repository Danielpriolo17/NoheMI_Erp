'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertTriangle, BarChart3, CheckCircle2, ClipboardCheck, Layers, Plus, RefreshCw, Search } from 'lucide-react';
import { type EstadoConteo, ListaBodegas, ListaConteos, ResultadoAbc, ResumenConteos } from '@nohemi/contracts';
import { Alerta, Badge, Boton, Card, IconButton, KpiRow, Selector, cn } from '@nohemi/ui';
import { DialogoConfirmacion } from '@/components/comun/DialogoConfirmacion';
import { Migas } from '@/components/comun/Migas';
import { useDiferido } from '@/hooks/useDiferido';
import { useRecurso } from '@/hooks/useRecurso';
import { api } from '@/lib/api';
import { formatoPorcentaje } from '@/lib/catalogo';
import { ESTADOS_CONTEO } from '@/lib/conteos';
import { formatoEntero, formatoPesos } from '@/lib/formato';
import { erroresDeApi } from '@/lib/formularios';
import { formatoFechaHora } from '@/lib/inventario';
import { useSesion } from '@/lib/sesion/SesionProvider';

const th = 'px-2 py-2 font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-middle first:pl-4 last:pr-4';
type Filtro = EstadoConteo | 'ABIERTOS' | '';
const FILTROS: readonly { valor: Filtro; etiqueta: string }[] = [
  { valor: 'ABIERTOS', etiqueta: 'Abiertos' },
  { valor: 'EN_CONTEO', etiqueta: 'En conteo' },
  { valor: 'EN_RECONTEO', etiqueta: 'En reconteo' },
  { valor: 'PENDIENTE_APROBACION', etiqueta: 'Por aprobar' },
  { valor: 'APROBADO', etiqueta: 'Aprobados' },
  { valor: 'ANULADO', etiqueta: 'Anulados' },
  { valor: '', etiqueta: 'Todos' },
];

/** RF-11 · Bandeja de conteos cíclicos: lo que se está contando, lo que espera aprobación y el historial. */
export function PanelConteos() {
  const router = useRouter();
  const parametros = useSearchParams();
  const { tienePermiso } = useSesion();
  const [q, setQ] = useState(() => parametros.get('q') ?? '');
  const [estado, setEstado] = useState<Filtro>(() => (parametros.get('estado') as Filtro | null) ?? 'ABIERTOS');
  const [bodegaId, setBodegaId] = useState('');
  const [abc, setAbc] = useState(false);
  const [resultadoAbc, setResultadoAbc] = useState<ResultadoAbc | null>(null);
  const qDiferido = useDiferido(q.trim());
  const p = new URLSearchParams();
  if (qDiferido) p.set('q', qDiferido);
  if (estado) p.set('estado', estado);
  if (bodegaId) p.set('bodegaId', bodegaId);
  const lista = useRecurso(`/inventario/conteos?${p.toString()}`, ListaConteos);
  const resumen = useRecurso('/inventario/conteos/resumen', ResumenConteos);
  const bodegas = useRecurso('/inventario/bodegas', ListaBodegas);
  const filas = lista.datos?.elementos ?? [];
  const conValor = filas.some((c) => c.valorNeto !== undefined);

  useEffect(() => {
    const u = new URLSearchParams();
    if (qDiferido) u.set('q', qDiferido);
    if (estado !== 'ABIERTOS') u.set('estado', estado);
    window.history.replaceState(null, '', u.size ? `?${u.toString()}` : window.location.pathname);
  }, [qDiferido, estado]);

  const recalcular = async () => {
    try {
      setResultadoAbc(await api('/inventario/conteos/abc/recalcular', { metodo: 'POST', esquema: ResultadoAbc }));
      setAbc(false);
    } catch (e) {
      throw new Error(erroresDeApi(e).general ?? 'No fue posible recalcular la clasificación');
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Inventario y Compras', href: '/inventario' }, { titulo: 'Conteos cíclicos' }]} />
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-64 flex-1">
          <h1 className="text-xl font-semibold text-nh-strong">Conteos cíclicos ABC</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">Toma física sin detener la ferretería: conteo ciego, reconteo fuera de tolerancia y ajustes solo con aprobación (RF-11).</p>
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
        {tienePermiso('traslados:aprobar') && (
          <Boton variante="secundario" icono={<Layers size={15} />} onClick={() => setAbc(true)}>
            Recalcular ABC
          </Boton>
        )}
        <Link href="/inventario/conteos/informe" className="inline-flex">
          <Boton variante="secundario" icono={<BarChart3 size={15} />} tabIndex={-1}>
            Exactitud (IRA)
          </Boton>
        </Link>
        {tienePermiso('traslados:crear') && (
          <Link href="/inventario/conteos/nuevo" className="inline-flex">
            <Boton icono={<Plus size={15} />} tabIndex={-1}>
              Nuevo conteo
            </Boton>
          </Link>
        )}
      </header>

      {resultadoAbc && (
        <Alerta tono="exito" icono={<CheckCircle2 size={15} />}>
          Clasificación actualizada {resultadoAbc.base === 'VENTAS' ? 'por el costo de lo vendido en 90 días' : 'por el valor del inventario (aún no hay ventas)'}: {formatoEntero(resultadoAbc.A)} productos A,{' '}
          {formatoEntero(resultadoAbc.B)} B y {formatoEntero(resultadoAbc.C)} C.
        </Alerta>
      )}
      {resumen.datos && (
        <KpiRow
          items={[
            { etiqueta: 'En conteo', valor: formatoEntero(resumen.datos.enCurso) },
            { etiqueta: 'Por aprobar', valor: formatoEntero(resumen.datos.porAprobar) },
            { etiqueta: 'Urgentes abiertos', valor: formatoEntero(resumen.datos.urgentes) },
          ]}
        />
      )}

      <div className="flex flex-wrap items-end gap-3">
        <div className="relative min-w-64 flex-1">
          <label htmlFor="buscar-conteo" className="sr-only">
            Buscar conteo
          </label>
          <Search size={16} className="pointer-events-none absolute inset-y-0 left-3 my-auto text-nh-muted" aria-hidden />
          <input
            id="buscar-conteo"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Número o SKU…"
            autoComplete="off"
            className="h-10 w-full rounded-md border border-nh-border bg-nh-canvas pl-9 pr-3 text-sm text-nh-strong outline-none placeholder:text-nh-muted/70 focus:border-nh-primary-bright focus:ring-1 focus:ring-nh-primary-bright"
          />
        </div>
        <Selector
          etiqueta="Bodega"
          className="w-64"
          value={bodegaId}
          vacia="Todas"
          onChange={(e) => setBodegaId(e.target.value)}
          opciones={(bodegas.datos ?? []).filter((b) => !b.esVirtual).map((b) => ({ valor: b.id, etiqueta: `${b.sucursal} · ${b.nombre}` }))}
        />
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

      <Card icono={<ClipboardCheck size={20} strokeWidth={1.75} />} titulo="Conteos" descripcion={lista.datos?.hayMas ? 'Se muestran los 100 más recientes: precise la búsqueda.' : undefined}>
        {lista.datos && filas.length === 0 && <p className="py-10 text-center text-[13px] text-nh-muted">No hay conteos con este filtro.</p>}
        {filas.length > 0 && (
          <div className={cn('-mx-4 overflow-x-auto', lista.cargando && 'opacity-70')}>
            <table className="w-full min-w-960px text-left text-[12px] tabular-nums">
              <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                <tr>
                  <th scope="col" className={th}>Conteo</th>
                  <th scope="col" className={th}>Bodega</th>
                  <th scope="col" className={th}>Alcance</th>
                  <th scope="col" className={th}>Corte</th>
                  <th scope="col" className={cn(th, 'text-right')}>Avance</th>
                  <th scope="col" className={cn(th, 'text-right')}>IRA</th>
                  {conValor && <th scope="col" className={cn(th, 'text-right')}>Neto</th>}
                  <th scope="col" className={th}>Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-nh-border">
                {filas.map((c) => {
                  const est = ESTADOS_CONTEO[c.estado];
                  const total = c.estado === 'EN_RECONTEO' ? c.aReconteo : c.lineas;
                  return (
                    <tr key={c.id} onClick={() => router.push(`/inventario/conteos/${c.id}`)} className="cursor-pointer text-nh-text hover:bg-white/0.03">
                      <td className={td}>
                        <Link href={`/inventario/conteos/${c.id}`} onClick={(e) => e.stopPropagation()} className="font-mono font-semibold text-nh-strong hover:underline">
                          {c.numero}
                        </Link>
                        <p className="text-[11px] text-nh-muted">{c.creadoPor.nombre}</p>
                      </td>
                      <td className={td}>
                        <span className="font-mono">{c.bodega.codigo}</span>
                        <p className="text-[11px] text-nh-muted">{c.bodega.sucursal}</p>
                      </td>
                      <td className={cn(td, 'max-w-260px truncate')}>{c.alcance}</td>
                      <td className={cn(td, 'whitespace-nowrap font-mono')}>{formatoFechaHora(c.corteEn)}</td>
                      <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>
                        {c.estado === 'EN_CONTEO' || c.estado === 'EN_RECONTEO' ? `${formatoEntero(c.contadas)} / ${formatoEntero(total)}` : formatoEntero(c.lineas)}
                      </td>
                      <td className={cn(td, 'text-right font-mono')}>{c.ira === null ? '—' : formatoPorcentaje(c.ira)}</td>
                      {conValor && (
                        <td className={cn(td, 'whitespace-nowrap text-right font-mono', Number(c.valorNeto ?? 0) < 0 ? 'text-nh-danger' : 'text-nh-strong')}>
                          {c.valorNeto == null ? '—' : formatoPesos(c.valorNeto)}
                        </td>
                      )}
                      <td className={td}>
                        <span className="flex flex-wrap gap-1">
                          <Badge tono={est.tono}>{est.etiqueta}</Badge>
                          {c.urgente && <Badge tono="peligro">Urgente</Badge>}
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

      {abc && (
        <DialogoConfirmacion titulo="Recalcular la clasificación ABC" textoConfirmar="Recalcular" onConfirmar={recalcular} onCancelar={() => setAbc(false)}>
          <p>
            Pareto sobre el costo de lo vendido en los últimos 90 días (mientras no haya ventas, sobre el valor del inventario): A hasta el 80 % del valor, B hasta el 95 %, el resto C. Los
            conteos ya iniciados conservan la clase de su corte.
          </p>
        </DialogoConfirmacion>
      )}
    </div>
  );
}