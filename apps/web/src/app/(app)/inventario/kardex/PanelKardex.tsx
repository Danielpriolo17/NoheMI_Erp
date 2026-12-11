'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, Download, History, Package, RefreshCw } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import {
  ExistenciasProducto, ListaBodegas, type MovimientoKardex, NOMBRES_MOVIMIENTO_KARDEX, ResultadoKardex,
} from '@nohemi/contracts';
import { Alerta, Boton, Campo, Card, IconButton, Selector, cn } from '@nohemi/ui';
import { SelectorProducto } from '@/components/catalogo/SelectorProducto';
import { Migas } from '@/components/comun/Migas';
import { useRecurso } from '@/hooks/useRecurso';
import { api } from '@/lib/api';
import { rutaProducto } from '@/lib/catalogo';
import { fechaCorta, formatoPesos } from '@/lib/formato';
import { formatoCantidadInv, formatoCosto, formatoFechaHora } from '@/lib/inventario';

const th = 'px-2 py-2 font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-top first:pl-4 last:pr-4';
const POR_PAGINA = 100;

/** RF-09 · Kardex cronológico e inalterable por SKU y bodega, valorizado y exportable. */
export function PanelKardex() {
  const parametros = useSearchParams();
  const [productoId, setProductoId] = useState(() => parametros.get('producto') ?? '');
  const [bodegaId, setBodegaId] = useState(() => parametros.get('bodega') ?? '');
  const [desdeFecha, setDesdeFecha] = useState('');
  const [hastaFecha, setHastaFecha] = useState('');
  const [movimientos, setMovimientos] = useState<MovimientoKardex[]>([]);
  const [producto, setProducto] = useState<ResultadoKardex['producto'] | null>(null);
  const [siguiente, setSiguiente] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const bodegas = useRecurso('/inventario/bodegas', ListaBodegas);
  const saldos = useRecurso(productoId ? `/inventario/existencias/producto/${productoId}` : null, ExistenciasProducto);

  const filtro = useMemo(() => {
    const p = new URLSearchParams({ productoId });
    if (bodegaId) p.set('bodegaId', bodegaId);
    if (desdeFecha) p.set('desde', desdeFecha);
    if (hastaFecha) p.set('hasta', hastaFecha);
    return p;
  }, [productoId, bodegaId, desdeFecha, hastaFecha]);

  const cargar = useCallback(
    async (antesDe: string | null) => {
      if (!productoId) return;
      setCargando(true);
      try {
        const p = new URLSearchParams(filtro);
        p.set('limite', String(POR_PAGINA));
        if (antesDe) p.set('antesDe', antesDe);
        const r = await api(`/inventario/kardex?${p.toString()}`, { esquema: ResultadoKardex });
        setProducto(r.producto);
        setMovimientos((previos) => (antesDe ? [...previos, ...r.elementos] : r.elementos));
        setSiguiente(r.siguiente);
        setError(null);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'No fue posible cargar el Kardex');
      }
      setCargando(false);
    },
    [filtro, productoId],
  );

  useEffect(() => {
    void cargar(null);
    const p = new URLSearchParams();
    if (productoId) p.set('producto', productoId);
    if (bodegaId) p.set('bodega', bodegaId);
    window.history.replaceState(null, '', p.size ? `?${p.toString()}` : window.location.pathname);
  }, [cargar, productoId, bodegaId]);

  const conCostos = movimientos.some((m) => m.costoUnitario !== undefined);
  const unidad = producto?.unidadBase ?? '';
  const bodegaFiltrada = saldos.datos?.porBodega.find((b) => b.bodega.id === bodegaId);

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Inventario y Compras', href: '/inventario' }, { titulo: 'Existencias', href: '/inventario/existencias' }, { titulo: 'Kardex' }]} />
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold text-nh-strong">Kardex valorizado</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">Movimientos inalterables por producto y bodega, del más reciente al más antiguo (RF-09).</p>
        </div>
        {productoId && (
          <>
            <IconButton etiqueta="Actualizar" onClick={() => void cargar(null)} disabled={cargando} className="text-nh-text hover:bg-white/5">
              <RefreshCw size={16} className={cargando ? 'animate-spin' : undefined} />
            </IconButton>
            <a href={`/api/v1/inventario/kardex/exportar?${filtro.toString()}`} download className="inline-flex">
              <Boton variante="secundario" icono={<Download size={15} />} tabIndex={-1} disabled={movimientos.length === 0}>
                Exportar a Excel
              </Boton>
            </a>
          </>
        )}
      </header>

      <div className="grid gap-3 lg:grid-cols-[1fr_16rem_10rem_10rem]">
        <SelectorProducto etiqueta="Producto" placeholder={producto ? `${producto.sku} · ${producto.nombre} (cambiar…)` : 'Producto: SKU, código de barras o nombre…'} onElegir={(p) => setProductoId(p.id)} />
        <Selector
          etiqueta="Bodega"
          className="[&_label]:sr-only"
          vacia="Todas las bodegas"
          opciones={(bodegas.datos ?? []).map((b) => ({ valor: b.id, etiqueta: `${b.sucursal} · ${b.nombre}` }))}
          value={bodegaId}
          onChange={(e) => setBodegaId(e.target.value)}
        />
        <Campo etiqueta="Desde" type="date" className="[&_label]:sr-only" value={desdeFecha} max={hastaFecha || undefined} onChange={(e) => setDesdeFecha(e.target.value)} />
        <Campo etiqueta="Hasta" type="date" className="[&_label]:sr-only" value={hastaFecha} min={desdeFecha || undefined} onChange={(e) => setHastaFecha(e.target.value)} />
      </div>

      {!productoId && (
        <Card icono={<History size={20} strokeWidth={1.75} />} titulo="Elija un producto" descripcion="Busque por SKU, código de barras o nombre; también puede llegar aquí desde Existencias o desde la ficha del producto." />
      )}

      {(error ?? saldos.error) && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{error ?? saldos.error}</Alerta>}

      {producto && (
        <Card
          icono={<Package size={20} strokeWidth={1.75} />}
          titulo={`${producto.sku} · ${producto.nombre}`}
          descripcion={
            saldos.datos
              ? `${bodegaFiltrada ? `En ${bodegaFiltrada.bodega.nombre}: ${formatoCantidadInv(bodegaFiltrada.fisico)} ${unidad} (${bodegaFiltrada.equivalencia})` : `Total: ${formatoCantidadInv(saldos.datos.total.fisico)} ${unidad} (${saldos.datos.total.equivalencia})`}${saldos.datos.cpp !== undefined ? ` · costo promedio ${formatoCosto(saldos.datos.cpp)}` : ''}${saldos.datos.valor !== undefined && !bodegaFiltrada ? ` · valor ${formatoPesos(saldos.datos.valor)}` : ''}`
              : undefined
          }
          extra={
            <Link href={rutaProducto(producto.id)} className="text-[13px] text-nh-primary-bright hover:underline">
              Ver ficha
            </Link>
          }
        >
          {movimientos.length === 0 && !cargando && <p className="py-8 text-center text-[13px] text-nh-muted">Sin movimientos para este filtro.</p>}
          {movimientos.length > 0 && (
            <div className={cn('-mx-4 overflow-x-auto', cargando && 'opacity-70')}>
              <table className="w-full min-w-1080px text-left text-[12px] tabular-nums">
                <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                  <tr>
                    <th scope="col" className={th}>Fecha</th>
                    <th scope="col" className={th}>Bodega</th>
                    <th scope="col" className={th}>Movimiento</th>
                    <th scope="col" className={th}>Documento</th>
                    <th scope="col" className={cn(th, 'text-right')}>Entrada</th>
                    <th scope="col" className={cn(th, 'text-right')}>Salida</th>
                    <th scope="col" className={cn(th, 'text-right')}>Saldo</th>
                    {conCostos && (
                      <>
                        <th scope="col" className={cn(th, 'text-right')}>Costo unit.</th>
                        <th scope="col" className={cn(th, 'text-right')}>Costo total</th>
                        <th scope="col" className={cn(th, 'text-right')}>CPP</th>
                      </>
                    )}
                    <th scope="col" className={th}>Usuario</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-nh-border">
                  {movimientos.map((m) => {
                    const entra = m.naturaleza === 'ENTRADA';
                    return (
                      <tr key={m.id} className="text-nh-text">
                        <td className={cn(td, 'whitespace-nowrap font-mono')}>
                          {formatoFechaHora(m.fecha)}
                          {m.fechaContable !== new Date(m.fecha).toLocaleDateString('en-CA') && <p className="text-[11px] text-nh-muted">Contable {fechaCorta(m.fechaContable)}</p>}
                        </td>
                        <td className={cn(td, 'whitespace-nowrap')}>
                          {m.bodega.nombre} <span className="font-mono text-[11px] text-nh-muted">{m.bodega.codigo}</span>
                        </td>
                        <td className={cn(td, 'whitespace-nowrap')}>
                          <span className={cn('inline-flex items-center gap-1', entra ? 'text-nh-success' : 'text-nh-danger')}>
                            {entra ? <ArrowDownLeft size={13} aria-hidden /> : <ArrowUpRight size={13} aria-hidden />}
                            {NOMBRES_MOVIMIENTO_KARDEX[m.tipo]}
                          </span>
                        </td>
                        <td className={cn(td, 'whitespace-nowrap font-mono')}>
                          {m.documento.tipo === 'AJUSTE' ? (
                            <Link href={`/inventario/ajustes/${m.documento.id}`} className="text-nh-primary-bright hover:underline">
                              {m.documento.numero}
                            </Link>
                          ) : (
                            m.documento.numero
                          )}
                        </td>
                        <td className={cn(td, 'text-right font-mono text-nh-success')}>{entra ? formatoCantidadInv(m.cantidad) : ''}</td>
                        <td className={cn(td, 'text-right font-mono text-nh-danger')}>{entra ? '' : formatoCantidadInv(m.cantidad)}</td>
                        <td className={cn(td, 'text-right font-mono font-semibold text-nh-strong')}>{formatoCantidadInv(m.saldoNuevo)}</td>
                        {conCostos && (
                          <>
                            <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>{m.costoUnitario !== undefined ? formatoCosto(m.costoUnitario) : ''}</td>
                            <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>{m.costoTotal !== undefined ? formatoPesos(m.costoTotal) : ''}</td>
                            <td className={cn(td, 'whitespace-nowrap text-right font-mono', m.cppNuevo !== m.cppAnterior && 'text-nh-primary-bright')}>
                              {m.cppNuevo !== undefined ? formatoCosto(m.cppNuevo) : ''}
                            </td>
                          </>
                        )}
                        <td className={cn(td, 'max-w-160px truncate text-nh-muted')}>{m.usuario}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {siguiente && (
            <div className="pt-3 text-center">
              <Boton variante="secundario" cargando={cargando} onClick={() => void cargar(siguiente)}>
                Cargar movimientos anteriores
              </Boton>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}