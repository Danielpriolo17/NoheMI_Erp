'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertTriangle, Ban, ChevronLeft, ChevronRight, History, RefreshCw, Search, Warehouse } from 'lucide-react';
import { ListaBodegas, MaestrosCatalogo, ResultadoExistencias } from '@nohemi/contracts';
import { Alerta, Badge, Boton, Card, Casilla, IconButton, KpiRow, Selector, cn } from '@nohemi/ui';
import { Migas } from '@/components/comun/Migas';
import { useDiferido } from '@/hooks/useDiferido';
import { useRecurso } from '@/hooks/useRecurso';
import { formatoPesos } from '@/lib/formato';
import { formatoCantidadInv, formatoCosto, rutaKardex } from '@/lib/inventario';

const th = 'px-2 py-2 font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-top first:pl-4 last:pr-4';
const POR_PAGINA = 50;

/** RF-06 · Existencias por bodega en unidad base y empaques equivalentes, valorizadas si el rol lo permite. */
export function PanelExistencias() {
  const router = useRouter();
  const parametros = useSearchParams();
  const [q, setQ] = useState(() => parametros.get('q') ?? '');
  const [bodegaId, setBodegaId] = useState(() => parametros.get('bodega') ?? '');
  const [categoriaId, setCategoriaId] = useState(() => parametros.get('categoria') ?? '');
  const [conSaldo, setConSaldo] = useState(() => parametros.get('todos') !== '1');
  const [desde, setDesde] = useState(0);
  const qDiferido = useDiferido(q.trim());

  const bodegas = useRecurso('/inventario/bodegas', ListaBodegas);
  const maestros = useRecurso('/catalogo/maestros', MaestrosCatalogo);
  const ruta = useMemo(() => {
    const p = new URLSearchParams({ limite: String(POR_PAGINA), desde: String(desde), conSaldo: String(conSaldo) });
    if (qDiferido) p.set('q', qDiferido);
    if (bodegaId) p.set('bodegaId', bodegaId);
    if (categoriaId) p.set('categoriaId', categoriaId);
    return `/inventario/existencias?${p.toString()}`;
  }, [qDiferido, bodegaId, categoriaId, conSaldo, desde]);
  const existencias = useRecurso(ruta, ResultadoExistencias);

  // Los filtros viven en la URL para volver del Kardex al mismo listado
  useEffect(() => {
    const p = new URLSearchParams();
    if (qDiferido) p.set('q', qDiferido);
    if (bodegaId) p.set('bodega', bodegaId);
    if (categoriaId) p.set('categoria', categoriaId);
    if (!conSaldo) p.set('todos', '1');
    window.history.replaceState(null, '', p.size ? `?${p.toString()}` : window.location.pathname);
  }, [qDiferido, bodegaId, categoriaId, conSaldo]);

  // Un filtro nuevo vuelve a la primera página
  useEffect(() => setDesde(0), [qDiferido, bodegaId, categoriaId, conSaldo]);

  const filas = existencias.datos?.elementos ?? [];
  const conCostos = filas.some((e) => e.cpp !== undefined);
  const conValor = existencias.datos?.valorTotal !== undefined;

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Inventario y Compras', href: '/inventario' }, { titulo: 'Existencias' }]} />
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold text-nh-strong">Existencias</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">Saldo por bodega en unidad base y en empaques equivalentes (RF-06). Abra una fila para ver su Kardex.</p>
        </div>
        <IconButton etiqueta="Actualizar" onClick={() => void existencias.recargar()} disabled={existencias.cargando} className="text-nh-text hover:bg-white/5">
          <RefreshCw size={16} className={existencias.cargando ? 'animate-spin' : undefined} />
        </IconButton>
      </header>

      {conValor && (
        <KpiRow
          items={[
            { etiqueta: 'Valor del inventario filtrado', valor: formatoPesos(existencias.datos?.valorTotal ?? '0') },
            { etiqueta: 'Filas en esta página', valor: `${filas.length}${existencias.datos?.hayMas ? '+' : ''}` },
          ]}
        />
      )}

      <div className="grid gap-3 lg:grid-cols-[1fr_auto_auto]">
        <div className="relative">
          <label htmlFor="buscar-existencia" className="sr-only">
            Buscar producto
          </label>
          <Search size={16} className="pointer-events-none absolute inset-y-0 left-3 my-auto text-nh-muted" aria-hidden />
          <input
            id="buscar-existencia"
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="SKU, nombre, marca o especificación…"
            autoComplete="off"
            className="h-10 w-full rounded-md border border-nh-border bg-nh-canvas pl-9 pr-3 text-sm text-nh-strong outline-none placeholder:text-nh-muted/70 focus:border-nh-primary-bright focus:ring-1 focus:ring-nh-primary-bright"
          />
        </div>
        <Selector
          etiqueta="Bodega"
          className="lg:w-64 [&_label]:sr-only"
          vacia="Todas las bodegas"
          opciones={(bodegas.datos ?? []).map((b) => ({ valor: b.id, etiqueta: `${b.sucursal} · ${b.nombre}` }))}
          value={bodegaId}
          onChange={(e) => setBodegaId(e.target.value)}
        />
        <Selector
          etiqueta="Categoría"
          className="lg:w-64 [&_label]:sr-only"
          vacia="Todas las categorías"
          opciones={(maestros.datos?.categorias ?? []).filter((c) => c.estado === 'ACTIVO').map((c) => ({ valor: c.id, etiqueta: c.ruta }))}
          value={categoriaId}
          onChange={(e) => setCategoriaId(e.target.value)}
        />
      </div>
      <Casilla etiqueta="Incluir productos con saldo en cero" checked={!conSaldo} onChange={(e) => setConSaldo(!e.target.checked)} />

      {(existencias.error ?? bodegas.error) && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{existencias.error ?? bodegas.error}</Alerta>}

      <Card icono={<Warehouse size={20} strokeWidth={1.75} />} titulo="Saldos" descripcion="Disponible = físico − reservado − vendido sin retirar (custodia).">
        {existencias.datos && filas.length === 0 && (
          <p className="py-10 text-center text-[13px] text-nh-muted">
            Sin existencias para este filtro. Las entradas llegan por compras, traslados o un{' '}
            <Link href="/inventario/ajustes/nuevo" className="text-nh-primary-bright hover:underline">
              ajuste de inventario inicial
            </Link>
            .
          </p>
        )}
        {filas.length > 0 && (
          <div className={cn('-mx-4 overflow-x-auto', existencias.cargando && 'opacity-70')}>
            <table className="w-full min-w-960px text-left text-[12px] tabular-nums">
              <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                <tr>
                  <th scope="col" className={th}>Producto</th>
                  <th scope="col" className={th}>Bodega</th>
                  <th scope="col" className={cn(th, 'text-right')}>Físico</th>
                  <th scope="col" className={cn(th, 'text-right')}>Disponible</th>
                  <th scope="col" className={cn(th, 'text-right')}>Comprometido</th>
                  <th scope="col" className={th}>En empaques</th>
                  {conCostos && <th scope="col" className={cn(th, 'text-right')}>Costo prom.</th>}
                  {conValor && <th scope="col" className={cn(th, 'text-right')}>Valor</th>}
                  <th scope="col" className={th}><span className="sr-only">Kardex</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-nh-border">
                {filas.map((e) => {
                  const comprometido = Number(e.reservado) + Number(e.custodia);
                  return (
                    <tr
                      key={`${e.producto.id}|${e.bodega.id}`}
                      onClick={() => router.push(rutaKardex(e.producto.id, e.bodega.id))}
                      className="cursor-pointer text-nh-text hover:bg-white/0.03"
                    >
                      <td className={cn(td, 'max-w-[320px]')}>
                        <p className="font-mono font-semibold text-nh-strong">{e.producto.sku}</p>
                        <p className="truncate text-[11px] text-nh-muted">{e.producto.nombre}</p>
                      </td>
                      <td className={cn(td, 'whitespace-nowrap')}>
                        {e.bodega.nombre} <span className="font-mono text-[11px] text-nh-muted">{e.bodega.codigo}</span>
                        {e.bloqueado && (
                          <Badge tono="peligro" className="ml-1.5">
                            <Ban size={10} aria-hidden /> Bloqueado
                          </Badge>
                        )}
                      </td>
                      <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>
                        {formatoCantidadInv(e.fisico)} <span className="text-nh-muted">{e.producto.unidadBase.codigo}</span>
                      </td>
                      <td className={cn(td, 'whitespace-nowrap text-right font-mono font-semibold', Number(e.disponible) > 0 ? 'text-nh-strong' : 'text-nh-muted')}>
                        {formatoCantidadInv(e.disponible)}
                      </td>
                      <td className={cn(td, 'text-right font-mono', comprometido > 0 ? 'text-nh-warning' : 'text-nh-muted')} title={`Reservado ${e.reservado} · custodia ${e.custodia}`}>
                        {formatoCantidadInv(comprometido)}
                      </td>
                      <td className={cn(td, 'whitespace-nowrap font-mono text-nh-muted')}>{e.equivalencia}</td>
                      {conCostos && <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>{e.cpp !== undefined ? formatoCosto(e.cpp) : '—'}</td>}
                      {conValor && <td className={cn(td, 'whitespace-nowrap text-right font-mono text-nh-strong')}>{e.valor !== undefined ? formatoPesos(e.valor) : '—'}</td>}
                      <td className={cn(td, 'text-right')}>
                        <History size={14} className="inline text-nh-muted" aria-label="Ver Kardex" />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {(desde > 0 || existencias.datos?.hayMas) && (
          <div className="flex items-center justify-end gap-2 pt-3">
            <Boton variante="secundario" icono={<ChevronLeft size={15} />} disabled={desde === 0} onClick={() => setDesde(Math.max(0, desde - POR_PAGINA))}>
              Anterior
            </Boton>
            <Boton variante="secundario" disabled={!existencias.datos?.hayMas} onClick={() => setDesde(desde + POR_PAGINA)}>
              Siguiente <ChevronRight size={15} />
            </Boton>
          </div>
        )}
      </Card>
    </div>
  );
}