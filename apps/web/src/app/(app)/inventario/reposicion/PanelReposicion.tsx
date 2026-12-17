'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertTriangle, Download, FilePlus2, PackageSearch, RefreshCw, Search, ShoppingCart } from 'lucide-react';
import { ListaBodegas, MaestrosCatalogo, ResultadoSugerencias } from '@nohemi/contracts';
import { Alerta, Badge, Boton, Card, Casilla, IconButton, KpiRow, Selector, cn } from '@nohemi/ui';
import { Migas } from '@/components/comun/Migas';
import { useDiferido } from '@/hooks/useDiferido';
import { useRecurso } from '@/hooks/useRecurso';
import { rutaProducto } from '@/lib/catalogo';
import { formatoEntero, formatoPesos } from '@/lib/formato';
import { guardarOcDesdeSugerencias } from '@/lib/compras';
import { NIVELES_STOCK, formatoCantidadInv } from '@/lib/inventario';
import { useSesion } from '@/lib/sesion/SesionProvider';

const th = 'px-2 py-2 font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-top first:pl-4 last:pr-4';

/** RF-09 · Quiebres de stock frente a mínimo, máximo y días de reposición, con la compra sugerida. */
export function PanelReposicion() {
  const router = useRouter();
  const { tienePermiso } = useSesion();
  const generaOc = tienePermiso('compras:crear');
  const [seleccion, setSeleccion] = useState<ReadonlySet<string>>(new Set());
  const [errorOc, setErrorOc] = useState<string | null>(null);
  const parametros = useSearchParams();
  const [q, setQ] = useState(() => parametros.get('q') ?? '');
  const [bodegaId, setBodegaId] = useState(() => parametros.get('bodega') ?? '');
  const [categoriaId, setCategoriaId] = useState(() => parametros.get('categoria') ?? '');
  const [conExceso, setConExceso] = useState(() => parametros.get('exceso') === '1');
  const qDiferido = useDiferido(q.trim());

  const bodegas = useRecurso('/inventario/bodegas', ListaBodegas);
  const maestros = useRecurso('/catalogo/maestros', MaestrosCatalogo);
  const consulta = useMemo(() => {
    const p = new URLSearchParams({ conExceso: String(conExceso) });
    if (qDiferido) p.set('q', qDiferido);
    if (bodegaId) p.set('bodegaId', bodegaId);
    if (categoriaId) p.set('categoriaId', categoriaId);
    return p.toString();
  }, [qDiferido, bodegaId, categoriaId, conExceso]);
  const sugerencias = useRecurso(`/inventario/sugerencias-compra?${consulta}`, ResultadoSugerencias);

  useEffect(() => {
    const p = new URLSearchParams();
    if (qDiferido) p.set('q', qDiferido);
    if (bodegaId) p.set('bodega', bodegaId);
    if (categoriaId) p.set('categoria', categoriaId);
    if (conExceso) p.set('exceso', '1');
    window.history.replaceState(null, '', p.size ? `?${p.toString()}` : window.location.pathname);
  }, [qDiferido, bodegaId, categoriaId, conExceso]);

  const filas = sugerencias.datos?.elementos ?? [];
  const comprables = filas.filter((f) => f.sugeridoBase !== null);
  const clave = (f: (typeof filas)[number]) => `${f.producto.id}|${f.bodega.id}`;
  const elegidas = comprables.filter((f) => seleccion.has(clave(f)));
  const alternar = (k: string) =>
    setSeleccion((x) => {
      const n = new Set(x);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  /** RF-08 · Solicitud de compra desde el punto de reorden: lleva lo elegido al formulario de OC. */
  const generarOrden = () => {
    setErrorOc(null);
    const sucursalDe = new Map((bodegas.datos ?? []).map((b) => [b.id, b.sucursalId]));
    const sedes = new Set(elegidas.map((f) => sucursalDe.get(f.bodega.id)));
    if (sedes.size > 1) {
      setErrorOc('Elija sugerencias de una sola sede: cada orden de compra se recibe en un almacén.');
      return;
    }
    // El mismo producto en varias bodegas de la sede se compra en una sola línea
    const porProducto = new Map<string, { productoId: string; cantidadBase: number; empaque: string | null }>();
    for (const f of elegidas) {
      const actual = porProducto.get(f.producto.id);
      porProducto.set(f.producto.id, {
        productoId: f.producto.id,
        cantidadBase: (actual?.cantidadBase ?? 0) + Number(f.sugeridoBase),
        empaque: actual?.empaque ?? f.sugeridoEmpaques?.codigo ?? null,
      });
    }
    const primera = elegidas[0];
    if (!primera) return;
    guardarOcDesdeSugerencias({
      bodegaId: primera.bodega.id,
      items: [...porProducto.values()].map((x) => ({ ...x, cantidadBase: String(x.cantidadBase) })),
    });
    router.push('/inventario/compras/nueva');
  };
  const contar = (...niveles: string[]) => filas.filter((f) => niveles.includes(f.nivel)).length;
  const conCostos = sugerencias.datos?.totalEstimado !== undefined;

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Inventario y Compras', href: '/inventario' }, { titulo: 'Sugerencias de compra' }]} />
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold text-nh-strong">Sugerencias de compra</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">
            Productos bajo el mínimo o en punto de reorden (mínimo + consumo diario × días de reposición), con la cantidad para volver al máximo en empaques de compra (RF-09).
          </p>
        </div>
        <IconButton etiqueta="Actualizar" onClick={() => void sugerencias.recargar()} disabled={sugerencias.cargando} className="text-nh-text hover:bg-white/5">
          <RefreshCw size={16} className={sugerencias.cargando ? 'animate-spin' : undefined} />
        </IconButton>
        <a href={`/api/v1/inventario/sugerencias-compra/exportar?${consulta}`} download className="inline-flex">
          <Boton variante="secundario" icono={<Download size={15} />} tabIndex={-1} disabled={filas.length === 0}>
            Exportar CSV
          </Boton>
        </a>
        {generaOc && (
          <Boton icono={<FilePlus2 size={15} />} disabled={elegidas.length === 0} onClick={generarOrden}>
            Generar orden de compra{elegidas.length ? ` (${elegidas.length})` : ''}
          </Boton>
        )}
      </header>
      {errorOc && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{errorOc}</Alerta>}

      <KpiRow
        items={[
          { etiqueta: 'Agotados', valor: formatoEntero(contar('AGOTADO')) },
          { etiqueta: 'Bajo el mínimo', valor: formatoEntero(contar('BAJO_MINIMO')) },
          { etiqueta: 'En punto de reorden', valor: formatoEntero(contar('REORDEN')) },
          conCostos
            ? { etiqueta: 'Compra estimada', valor: formatoPesos(sugerencias.datos?.totalEstimado ?? '0') }
            : { etiqueta: 'Sobre el máximo', valor: conExceso ? formatoEntero(contar('SOBRE_MAXIMO')) : '—' },
        ]}
      />

      <div className="grid gap-3 lg:grid-cols-[1fr_auto_auto]">
        <div className="relative">
          <label htmlFor="buscar-sugerencia" className="sr-only">
            Buscar producto
          </label>
          <Search size={16} className="pointer-events-none absolute inset-y-0 left-3 my-auto text-nh-muted" aria-hidden />
          <input
            id="buscar-sugerencia"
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
          opciones={(bodegas.datos ?? []).filter((b) => !b.esVirtual).map((b) => ({ valor: b.id, etiqueta: `${b.sucursal} · ${b.nombre}` }))}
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
      <Casilla etiqueta="Incluir excesos de inventario (sobre el máximo)" checked={conExceso} onChange={(e) => setConExceso(e.target.checked)} />

      {(sugerencias.error ?? bodegas.error) && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{sugerencias.error ?? bodegas.error}</Alerta>}

      <Card
        icono={<ShoppingCart size={20} strokeWidth={1.75} />}
        titulo="Quiebres de stock"
        descripcion={`Consumo diario = ventas y mermas de los últimos ${sugerencias.datos?.diasHistoria ?? 90} días. Los parámetros se fijan en la ficha de cada producto.`}
      >
        {sugerencias.datos && filas.length === 0 && (
          <div className="flex flex-col items-center gap-2 py-10 text-center text-[13px] text-nh-muted">
            <PackageSearch size={28} strokeWidth={1.5} aria-hidden />
            <p>Ningún producto parametrizado necesita compra con este filtro.</p>
            <p className="text-[12px]">
              Defina stock mínimo y máximo desde la ficha del producto, en{' '}
              <Link href="/inventario/productos" className="text-nh-primary-bright hover:underline">
                el catálogo
              </Link>
              .
            </p>
          </div>
        )}
        {filas.length > 0 && (
          <div className={cn('-mx-4 overflow-x-auto', sugerencias.cargando && 'opacity-70')}>
            <table className="w-full min-w-1080px text-left text-[12px] tabular-nums">
              <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                <tr>
                  {generaOc && (
                    <th scope="col" className={cn(th, 'w-8')}>
                      <input
                        type="checkbox"
                        aria-label="Elegir todas las sugerencias con compra"
                        checked={comprables.length > 0 && elegidas.length === comprables.length}
                        onChange={(e) => setSeleccion(e.target.checked ? new Set(comprables.map(clave)) : new Set())}
                        className="size-4 accent-nh-primary-bright"
                      />
                    </th>
                  )}
                  <th scope="col" className={th}>Producto</th>
                  <th scope="col" className={th}>Bodega</th>
                  <th scope="col" className={th}>Estado</th>
                  <th scope="col" className={cn(th, 'text-right')}>Disponible</th>
                  <th scope="col" className={cn(th, 'text-right')}>Mín / Máx</th>
                  <th scope="col" className={cn(th, 'text-right')}>Consumo / día</th>
                  <th scope="col" className={cn(th, 'text-right')}>Cobertura</th>
                  <th scope="col" className={cn(th, 'text-right')}>Reorden</th>
                  <th scope="col" className={cn(th, 'text-right')}>Comprar</th>
                  {conCostos && <th scope="col" className={cn(th, 'text-right')}>Costo est.</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-nh-border">
                {filas.map((f) => {
                  const u = f.producto.unidadBase;
                  const nivel = NIVELES_STOCK[f.nivel];
                  return (
                    <tr key={clave(f)} className={cn('text-nh-text hover:bg-white/0.03', seleccion.has(clave(f)) && 'bg-nh-primary/10')}>
                      {generaOc && (
                        <td className={td}>
                          {f.sugeridoBase !== null && (
                            <input
                              type="checkbox"
                              aria-label={`Incluir ${f.producto.sku} de ${f.bodega.codigo} en la orden de compra`}
                              checked={seleccion.has(clave(f))}
                              onChange={() => alternar(clave(f))}
                              className="mt-0.5 size-4 accent-nh-primary-bright"
                            />
                          )}
                        </td>
                      )}
                      <td className={cn(td, 'max-w-300px')}>
                        <Link href={rutaProducto(f.producto.id)} className="font-mono font-semibold text-nh-strong hover:underline">
                          {f.producto.sku}
                        </Link>
                        <p className="truncate text-[11px] text-nh-muted">{f.producto.nombre}</p>
                        <p className="truncate text-[11px] text-nh-muted/80">
                          {[f.producto.marca, f.producto.categoria].filter(Boolean).join(' · ')}
                        </p>
                      </td>
                      <td className={cn(td, 'whitespace-nowrap')}>
                        {f.bodega.nombre} <span className="font-mono text-[11px] text-nh-muted">{f.bodega.codigo}</span>
                      </td>
                      <td className={td}>
                        <Badge tono={nivel.tono}>{nivel.etiqueta}</Badge>
                      </td>
                      <td className={cn(td, 'whitespace-nowrap text-right font-mono font-semibold', Number(f.disponible) > 0 ? 'text-nh-strong' : 'text-nh-danger')}>
                        {formatoCantidadInv(f.disponible)} <span className="font-normal text-nh-muted">{u}</span>
                      </td>
                      <td className={cn(td, 'whitespace-nowrap text-right font-mono text-nh-muted')}>
                        {formatoCantidadInv(f.stockMinimo)} / {Number(f.stockMaximo) > 0 ? formatoCantidadInv(f.stockMaximo) : '—'}
                      </td>
                      <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>{Number(f.consumoDiario) > 0 ? formatoCantidadInv(f.consumoDiario) : <span className="text-nh-muted">sin ventas</span>}</td>
                      <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>
                        {f.coberturaDias !== null ? (
                          <span className={Number(f.coberturaDias) <= f.diasReposicion ? 'text-nh-warning' : undefined}>{formatoCantidadInv(f.coberturaDias)} d</span>
                        ) : (
                          <span className="text-nh-muted">—</span>
                        )}
                      </td>
                      <td className={cn(td, 'whitespace-nowrap text-right font-mono text-nh-muted')}>{formatoCantidadInv(f.puntoReorden)}</td>
                      <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>
                        {f.sugeridoBase === null ? (
                          <span className="text-nh-muted">No comprar</span>
                        ) : (
                          <>
                            <span className="block font-semibold text-nh-strong">
                              {f.sugeridoEmpaques ? `${formatoCantidadInv(f.sugeridoEmpaques.cantidad)} ${f.sugeridoEmpaques.codigo}` : `${formatoCantidadInv(f.sugeridoBase)} ${u}`}
                            </span>
                            {f.sugeridoEmpaques && (
                              <span className="block text-[11px] text-nh-muted">
                                = {formatoCantidadInv(f.sugeridoBase)} {u}
                              </span>
                            )}
                          </>
                        )}
                      </td>
                      {conCostos && <td className={cn(td, 'whitespace-nowrap text-right font-mono text-nh-strong')}>{f.costoEstimado ? formatoPesos(f.costoEstimado) : '—'}</td>}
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