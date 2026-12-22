'use client';

import { Fragment, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, History, Save, Search, Tags, Undo2, Wand2, X } from 'lucide-react';
import { ListasPrecios, MaestrosCatalogo, NOMBRES_SEGMENTO, type PrecioPresentacion, PreciosGuardados, PreciosLista } from '@nohemi/contracts';
import { Alerta, Badge, Boton, Card, IconButton, Selector, cn } from '@nohemi/ui';
import { Cargando } from '@/components/comun/Cargando';
import { Migas } from '@/components/comun/Migas';
import { useDiferido } from '@/hooks/useDiferido';
import { useRecurso } from '@/hooks/useRecurso';
import { api, ErrorApi } from '@/lib/api';
import { formatoPorcentaje } from '@/lib/catalogo';
import { normalizarNumero } from '@/lib/compras';
import { formatoEntero, formatoPesos } from '@/lib/formato';
import { erroresDeApi } from '@/lib/formularios';
import { conIvaDesde, sinIvaDesde, TONO_SEGMENTO } from '@/lib/precios';
import { useSesion } from '@/lib/sesion/SesionProvider';
import { DialogoAjusteMasivo } from './DialogoAjusteMasivo';
import { DialogoHistorialPrecio } from './DialogoHistorialPrecio';
import { EscalasLista } from './EscalasLista';

const th = 'px-2 py-2 text-left font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-1.5 align-middle first:pl-4 last:pr-4';
const entrada = 'h-8 w-full rounded border bg-nh-canvas px-2 text-right font-mono text-[12px] text-nh-strong outline-none focus:border-nh-primary-bright disabled:opacity-60';

/** Cambio pendiente de una presentación: precio sin IVA (null = retirar de la lista). */
interface Pendiente {
  sinIva: string | null;
  conIva: string;
  ivaPct: string;
  original: string | null;
  minimo: string | null | undefined;
  etiqueta: string;
}

/**
 * RF-12 · Precios de una lista por presentación de venta. Se edita con o sin IVA; los cambios
 * se acumulan entre páginas y se guardan juntos. Un precio por debajo del mínimo de su
 * categoría no se puede guardar.
 */
export function EditorPrecios({ id }: { id: string }) {
  const { tienePermiso } = useSesion();
  const editable = tienePermiso('costos:editar');
  const listas = useRecurso('/ventas/listas?todas=1', ListasPrecios);
  const maestros = useRecurso('/catalogo/maestros', MaestrosCatalogo);
  const [pestana, setPestana] = useState<'PRECIOS' | 'ESCALAS'>('PRECIOS');
  const [q, setQ] = useState('');
  const [categoriaId, setCategoriaId] = useState('');
  const [vista, setVista] = useState<'TODOS' | 'SIN_PRECIO' | 'BAJO_MARGEN'>('TODOS');
  const [pagina, setPagina] = useState(1);
  const qDiferido = useDiferido(q.trim());
  const p = new URLSearchParams({ vista, pagina: String(pagina) });
  if (qDiferido) p.set('q', qDiferido);
  if (categoriaId) p.set('categoriaId', categoriaId);
  const precios = useRecurso(`/ventas/listas/${id}/precios?${p.toString()}`, PreciosLista);
  const [pendientes, setPendientes] = useState<Record<string, Pendiente>>({});
  const [aviso, setAviso] = useState<string | null>(null);
  const [error, setError] = useState<{ mensaje: string; productoUnidadId?: string } | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [masivo, setMasivo] = useState(false);
  const [historial, setHistorial] = useState<{ pu: string; titulo: string; ivaPct: string } | null>(null);

  const lista = listas.datos?.find((l) => l.id === id);
  const categorias = maestros.datos?.categorias ?? [];
  const conCostos = useMemo(() => precios.datos?.elementos.some((f) => f.presentaciones.some((x) => x.costo !== undefined)) ?? false, [precios.datos]);
  const conMargen = useMemo(() => precios.datos?.elementos.some((f) => f.presentaciones.some((x) => x.margenPct !== undefined)) ?? false, [precios.datos]);
  const nPendientes = Object.keys(pendientes).length;

  if (listas.datos && !lista) {
    return (
      <div className="mx-auto max-w-xl pt-10">
        <Card icono={<Tags size={20} strokeWidth={1.75} />} titulo="Lista no encontrada" descripcion="La dirección no corresponde a una lista de precios." />
      </div>
    );
  }
  if (!lista) return <Cargando mensaje="Cargando lista…" />;
  const editableLista = editable && lista.estado === 'ACTIVO';
  const totalPaginas = Math.max(1, Math.ceil((precios.datos?.total ?? 0) / (precios.datos?.porPagina ?? 40)));

  const cambiar = (x: PrecioPresentacion, ivaPct: string, etiqueta: string, campo: 'sin' | 'con', valor: string) => {
    setAviso(null);
    setPendientes((prev) => {
      const sinIva = campo === 'sin' ? normalizarNumero(valor) : sinIvaDesde(valor, ivaPct);
      const conIva = campo === 'con' ? valor : conIvaDesde(valor, ivaPct);
      const sigue = { ...prev };
      if (sinIva === (x.precio ?? '') && campo === 'sin' && valor === (x.precio ?? '')) delete sigue[x.productoUnidadId];
      else sigue[x.productoUnidadId] = { sinIva: sinIva || null, conIva, ivaPct, original: x.precio, minimo: x.precioMinimo, etiqueta };
      return sigue;
    });
  };
  const retirar = (x: PrecioPresentacion, ivaPct: string, etiqueta: string) =>
    setPendientes((prev) => ({ ...prev, [x.productoUnidadId]: { sinIva: null, conIva: '', ivaPct, original: x.precio, minimo: x.precioMinimo, etiqueta } }));
  const deshacer = (pu: string) =>
    setPendientes((prev) => {
      const sigue = { ...prev };
      delete sigue[pu];
      return sigue;
    });

  const guardar = async () => {
    const cambios = Object.entries(pendientes)
      .filter(([, v]) => v.sinIva !== v.original)
      .map(([productoUnidadId, v]) => ({ productoUnidadId, precio: v.sinIva }));
    if (cambios.length === 0) {
      setPendientes({});
      return;
    }
    setGuardando(true);
    setError(null);
    try {
      const r = await api(`/ventas/listas/${id}/precios`, { metodo: 'PUT', cuerpo: { cambios }, esquema: PreciosGuardados });
      setPendientes({});
      setAviso(`${formatoEntero(r.actualizados)} precio${r.actualizados === 1 ? '' : 's'} actualizado${r.actualizados === 1 ? '' : 's'}. Quedaron en el historial.`);
      await Promise.all([precios.recargar(), listas.recargar()]);
    } catch (e) {
      const r = erroresDeApi(e);
      const pu = e instanceof ErrorApi ? e.detalle?.productoUnidadId : undefined;
      setError({ mensaje: r.general ?? Object.values(r.campos)[0] ?? 'No fue posible guardar', ...(typeof pu === 'string' ? { productoUnidadId: pu } : {}) });
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-20">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Ventas y POS', href: '/ventas' }, { titulo: 'Listas de precios', href: '/ventas/listas' }, { titulo: lista.nombre }]} />
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-64 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm font-semibold text-nh-primary-bright">{lista.codigo}</span>
            <Badge tono={TONO_SEGMENTO[lista.segmento]}>{NOMBRES_SEGMENTO[lista.segmento]}</Badge>
            {lista.predeterminada && <Badge tono="primario">Predeterminada</Badge>}
            {lista.estado === 'INACTIVO' && <Badge tono="neutro">Inactiva</Badge>}
          </div>
          <h1 className="mt-0.5 text-xl font-semibold text-nh-strong">{lista.nombre}</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">
            {formatoEntero(lista.precios)} precios · {formatoEntero(lista.escalas)} descuentos por volumen{lista.predeterminada ? ' · respaldo de las demás listas' : ''}
          </p>
        </div>
        {editableLista && (
          <Boton variante="secundario" icono={<Wand2 size={15} />} onClick={() => setMasivo(true)} disabled={nPendientes > 0} title={nPendientes > 0 ? 'Guarde o descarte los cambios pendientes' : undefined}>
            Ajuste masivo
          </Boton>
        )}
      </header>

      <div role="tablist" aria-label="Secciones" className="flex w-fit gap-1 rounded-md border border-nh-border bg-nh-surface p-1">
        {(
          [
            ['PRECIOS', 'Precios'],
            ['ESCALAS', 'Descuentos por volumen'],
          ] as const
        ).map(([v, e]) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={pestana === v}
            onClick={() => setPestana(v)}
            className={cn('rounded px-3 py-1 text-[12px] transition-colors', pestana === v ? 'bg-nh-primary text-white' : 'text-nh-muted hover:bg-white/5 hover:text-nh-strong')}
          >
            {e}
          </button>
        ))}
      </div>

      {pestana === 'ESCALAS' && <EscalasLista listaId={id} editable={editableLista} categorias={categorias} onCambio={() => void listas.recargar()} />}

      {pestana === 'PRECIOS' && (
        <>
          {aviso && <Alerta tono="exito" icono={<CheckCircle2 size={15} />}>{aviso}</Alerta>}
          {error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{error.mensaje}</Alerta>}
          {!editable && <Alerta tono="info">Consulta: los precios los administra gerencia.</Alerta>}

          <div className="flex flex-wrap items-end gap-3">
            <div className="relative min-w-64 flex-1">
              <label htmlFor="buscar-precio" className="sr-only">
                Buscar producto
              </label>
              <Search size={16} className="pointer-events-none absolute inset-y-0 left-3 my-auto text-nh-muted" aria-hidden />
              <input
                id="buscar-precio"
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setPagina(1);
                }}
                placeholder="SKU o nombre…"
                autoComplete="off"
                className="h-10 w-full rounded-md border border-nh-border bg-nh-canvas pl-9 pr-3 text-sm text-nh-strong outline-none placeholder:text-nh-muted/70 focus:border-nh-primary-bright focus:ring-1 focus:ring-nh-primary-bright"
              />
            </div>
            <Selector
              etiqueta="Categoría"
              className="w-64"
              value={categoriaId}
              vacia="Todas"
              onChange={(e) => {
                setCategoriaId(e.target.value);
                setPagina(1);
              }}
              opciones={categorias.filter((c) => c.estado === 'ACTIVO').map((c) => ({ valor: c.id, etiqueta: c.ruta }))}
            />
            <div role="tablist" aria-label="Vista" className="flex gap-1 rounded-md border border-nh-border bg-nh-surface p-1">
              {(
                [
                  ['TODOS', 'Todos'],
                  ['SIN_PRECIO', 'Sin precio'],
                  ...(conMargen || vista === 'BAJO_MARGEN' ? ([['BAJO_MARGEN', 'Bajo el margen']] as const) : []),
                ] as const
              ).map(([v, e]) => (
                <button
                  key={v}
                  type="button"
                  role="tab"
                  aria-selected={vista === v}
                  onClick={() => {
                    setVista(v);
                    setPagina(1);
                  }}
                  className={cn('rounded px-2.5 py-1 text-[12px] transition-colors', vista === v ? 'bg-nh-primary text-white' : 'text-nh-muted hover:bg-white/5 hover:text-nh-strong')}
                >
                  {e}
                </button>
              ))}
            </div>
          </div>

          <Card
            icono={<Tags size={20} strokeWidth={1.75} />}
            titulo="Precios por presentación de venta"
            descripcion={editableLista ? 'Escriba el precio sin IVA o con IVA: el otro se calcula solo.' : 'Precios sin IVA y con IVA por presentación de venta.'}
          >
            {precios.error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{precios.error}</Alerta>}
            {precios.datos && precios.datos.elementos.length === 0 && <p className="py-10 text-center text-[13px] text-nh-muted">Ningún producto con este filtro.</p>}
            {(precios.datos?.elementos.length ?? 0) > 0 && (
              <div className={cn('-mx-4 overflow-x-auto', precios.cargando && 'opacity-70')}>
                <table className="w-full min-w-980px text-[12px] tabular-nums">
                  <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                    <tr>
                      <th scope="col" className={th}>Producto</th>
                      <th scope="col" className={th}>Presentación</th>
                      <th scope="col" className={cn(th, 'w-36 text-right')}>Sin IVA</th>
                      <th scope="col" className={cn(th, 'w-36 text-right')}>Con IVA</th>
                      {!lista.predeterminada && <th scope="col" className={cn(th, 'text-right')}>Predeterminada</th>}
                      {conCostos && <th scope="col" className={cn(th, 'text-right')}>Costo</th>}
                      {conCostos && <th scope="col" className={cn(th, 'text-right')}>Mínimo</th>}
                      {conMargen && <th scope="col" className={cn(th, 'text-right')}>Margen</th>}
                      <th scope="col" className={cn(th, 'w-20')}>
                        <span className="sr-only">Acciones</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-nh-border">
                    {(precios.datos?.elementos ?? []).map((f) => (
                      <Fragment key={f.producto.id}>
                        {f.presentaciones.map((x, i) => {
                          const etiqueta = `${f.producto.sku} · ${x.unidad}`;
                          const pend = pendientes[x.productoUnidadId];
                          // El precio se guarda con 6 decimales; se muestra con 2 mientras no se edite
                          const sinIva = pend ? (pend.sinIva ?? '') : x.precio ? String(Math.round(Number(x.precio) * 100) / 100) : '';
                          const conIva = pend ? pend.conIva : x.precio ? conIvaDesde(x.precio, f.producto.ivaPct) : '';
                          const bajo = sinIva !== '' && x.precioMinimo != null && Number(sinIva) < Number(x.precioMinimo);
                          const marcado = error?.productoUnidadId === x.productoUnidadId;
                          const margen = sinIva && x.costo && Number(x.costo) > 0 ? (((Number(sinIva) - Number(x.costo)) / Number(x.costo)) * 100).toFixed(2) : null;
                          return (
                            <tr key={x.productoUnidadId} className={cn('text-nh-text', pend && 'bg-nh-primary/5', i > 0 && 'border-t-0')}>
                              {i === 0 && (
                                <td className={cn(td, 'max-w-300px align-top')} rowSpan={f.presentaciones.length}>
                                  <p className="flex items-center gap-1.5">
                                    <span className="font-mono font-semibold text-nh-strong">{f.producto.sku}</span>
                                    {f.producto.esKit && <Badge tono="primario">Kit</Badge>}
                                  </p>
                                  <p className="truncate text-[11px] text-nh-muted">{f.producto.nombre}</p>
                                  <p className="text-[10px] text-nh-muted">
                                    {f.producto.categoria} · IVA {formatoPorcentaje(f.producto.ivaPct)}
                                    {conCostos ? ` · margen mín. ${formatoPorcentaje(f.producto.margenMinimoPct)}` : ''}
                                  </p>
                                </td>
                              )}
                              <td className={cn(td, 'whitespace-nowrap')}>
                                <span className="font-mono text-nh-strong">{x.unidad}</span>
                                {Number(x.factor) !== 1 && <span className="text-[11px] text-nh-muted"> × {x.factor}</span>}
                                {x.predeterminada && <span className="ml-1 text-[10px] text-nh-primary-bright">predet.</span>}
                              </td>
                              <td className={td}>
                                <label htmlFor={`sin-${x.productoUnidadId}`} className="sr-only">
                                  Precio sin IVA de {etiqueta}
                                </label>
                                <input
                                  id={`sin-${x.productoUnidadId}`}
                                  inputMode="decimal"
                                  value={sinIva}
                                  placeholder="—"
                                  disabled={!editableLista}
                                  aria-invalid={bajo || marcado}
                                  onChange={(e) => cambiar(x, f.producto.ivaPct, etiqueta, 'sin', e.target.value)}
                                  className={cn(entrada, bajo || marcado ? 'border-nh-danger' : 'border-nh-border')}
                                />
                              </td>
                              <td className={td}>
                                <label htmlFor={`con-${x.productoUnidadId}`} className="sr-only">
                                  Precio con IVA de {etiqueta}
                                </label>
                                <input
                                  id={`con-${x.productoUnidadId}`}
                                  inputMode="decimal"
                                  value={conIva}
                                  placeholder="—"
                                  disabled={!editableLista}
                                  onChange={(e) => cambiar(x, f.producto.ivaPct, etiqueta, 'con', e.target.value)}
                                  className={cn(entrada, 'border-nh-border')}
                                />
                                {bajo && <p className="mt-0.5 text-right text-[10px] text-nh-danger">Bajo el mínimo</p>}
                              </td>
                              {!lista.predeterminada && (
                                <td className={cn(td, 'text-right font-mono text-nh-muted')}>{x.referencia ? formatoPesos(conIvaDesde(x.referencia, f.producto.ivaPct)) : '—'}</td>
                              )}
                              {conCostos && <td className={cn(td, 'text-right font-mono')}>{x.costo && Number(x.costo) > 0 ? formatoPesos(x.costo) : <span className="text-nh-muted">sin costo</span>}</td>}
                              {conCostos && <td className={cn(td, 'text-right font-mono text-nh-muted')}>{x.precioMinimo ? formatoPesos(x.precioMinimo) : '—'}</td>}
                              {conMargen && (
                                <td className={cn(td, 'text-right font-mono', bajo ? 'text-nh-danger' : 'text-nh-strong')}>{margen === null ? '—' : formatoPorcentaje(margen)}</td>
                              )}
                              <td className={cn(td, 'whitespace-nowrap text-right')}>
                                {pend ? (
                                  <IconButton etiqueta={`Deshacer cambio de ${etiqueta}`} onClick={() => deshacer(x.productoUnidadId)} className="size-7 text-nh-muted hover:bg-white/5">
                                    <Undo2 size={14} />
                                  </IconButton>
                                ) : (
                                  <>
                                    {x.actualizadoEn && (
                                      <IconButton
                                        etiqueta={`Historial de ${etiqueta}`}
                                        onClick={() => setHistorial({ pu: x.productoUnidadId, titulo: etiqueta, ivaPct: f.producto.ivaPct })}
                                        className="size-7 text-nh-muted hover:bg-white/5"
                                      >
                                        <History size={14} />
                                      </IconButton>
                                    )}
                                    {editableLista && x.precio && (
                                      <IconButton etiqueta={`Retirar el precio de ${etiqueta}`} onClick={() => retirar(x, f.producto.ivaPct, etiqueta)} className="size-7 text-nh-muted hover:bg-white/5 hover:text-nh-danger">
                                        <X size={14} />
                                      </IconButton>
                                    )}
                                  </>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {(precios.datos?.total ?? 0) > 0 && (
              <div className="mt-3 flex items-center justify-between text-[12px] text-nh-muted">
                <span>
                  {formatoEntero(precios.datos?.total ?? 0)} productos · página {pagina} de {totalPaginas}
                </span>
                <div className="flex gap-1">
                  <IconButton etiqueta="Página anterior" disabled={pagina <= 1} onClick={() => setPagina((x) => x - 1)} className="text-nh-muted hover:bg-white/5">
                    <ChevronLeft size={16} />
                  </IconButton>
                  <IconButton etiqueta="Página siguiente" disabled={pagina >= totalPaginas} onClick={() => setPagina((x) => x + 1)} className="text-nh-muted hover:bg-white/5">
                    <ChevronRight size={16} />
                  </IconButton>
                </div>
              </div>
            )}
          </Card>
        </>
      )}

      {nPendientes > 0 && (
        <div className="fixed inset-x-0 bottom-7 z-20 border-t border-nh-border bg-nh-surface/95 px-4 py-2 backdrop-blur md:left-220px">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3">
            <p className="min-w-0 flex-1 text-[13px] text-nh-strong">
              {formatoEntero(nPendientes)} cambio{nPendientes === 1 ? '' : 's'} sin guardar
              <span className="ml-2 truncate text-[12px] text-nh-muted">{Object.values(pendientes).slice(0, 3).map((v) => v.etiqueta).join(', ')}{nPendientes > 3 ? '…' : ''}</span>
            </p>
            <Boton variante="secundario" onClick={() => setPendientes({})} disabled={guardando}>
              Descartar
            </Boton>
            <Boton icono={<Save size={15} />} onClick={() => void guardar()} disabled={guardando}>
              Guardar cambios
            </Boton>
          </div>
        </div>
      )}

      {masivo && listas.datos && (
        <DialogoAjusteMasivo
          lista={lista}
          listas={listas.datos}
          categorias={categorias}
          onCerrar={() => setMasivo(false)}
          onAplicado={(n) => {
            setMasivo(false);
            setAviso(`Ajuste masivo aplicado: ${formatoEntero(n)} precio${n === 1 ? '' : 's'} actualizado${n === 1 ? '' : 's'}.`);
            void precios.recargar();
            void listas.recargar();
          }}
        />
      )}
      {historial && <DialogoHistorialPrecio listaId={id} productoUnidadId={historial.pu} titulo={historial.titulo} ivaPct={historial.ivaPct} onCerrar={() => setHistorial(null)} />}
    </div>
  );
}