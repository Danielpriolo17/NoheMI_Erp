'use client';

import { type KeyboardEvent as ReactKeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertTriangle, Barcode, Boxes, Layers, PackagePlus, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import { type FiltroProductos, LecturaCodigo, MaestrosCatalogo } from '@nohemi/contracts';
import { Alerta, Badge, Boton, Card, IconButton, Kbd, Selector, cn } from '@nohemi/ui';
import { Migas } from '@/components/comun/Migas';
import { useAtajos } from '@/hooks/UseAtajos';
import { useBusquedaProductos } from '@/hooks/useBusquedaProductos';
import { useRecurso } from '@/hooks/useRecurso';
import { ErrorApi, api } from '@/lib/api';
import { etiquetaCombo } from '@/lib/atajos';
import { ESTADOS_PRODUCTO, formatoPorcentaje, rutaProducto } from '@/lib/catalogo';
import { formatoPesos } from '@/lib/formato';
import { useSesion } from '@/lib/sesion/SesionProvider';

const th = 'px-2 py-2 font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-top first:pl-4 last:pr-4';
type Estado = NonNullable<FiltroProductos['estado']>;

/** Un texto sin espacios puede ser un SKU o un código leído con el escáner. */
const pareceCodigo = (q: string) => /^[A-Za-z0-9._-]{3,40}$/.test(q);

/** RF-05 · Búsqueda del catálogo: primero el buscador, con teclado y lector de códigos. */
export function PanelProductos() {
  const router = useRouter();
  const parametros = useSearchParams();
  const { tienePermiso } = useSesion();
  const maestros = useRecurso('/catalogo/maestros', MaestrosCatalogo);
  const [q, setQ] = useState(() => parametros.get('q') ?? '');
  const [categoriaId, setCategoriaId] = useState(() => parametros.get('categoria') ?? '');
  const [marcaId, setMarcaId] = useState(() => parametros.get('marca') ?? '');
  const [estado, setEstado] = useState<Estado>(() => (parametros.get('estado') as Estado | null) ?? 'ACTIVO');
  const [activo, setActivo] = useState(0);
  const [aviso, setAviso] = useState<string | null>(null);
  const buscador = useRef<HTMLInputElement>(null);
  const tabla = useRef<HTMLTableSectionElement>(null);

  const filtro = useMemo<FiltroProductos>(
    () => ({ q, ...(categoriaId ? { categoriaId } : {}), ...(marcaId ? { marcaId } : {}), estado, limite: 50 }),
    [q, categoriaId, marcaId, estado],
  );
  const busqueda = useBusquedaProductos(filtro);
  const lista = busqueda.elementos;
  const indice = Math.min(activo, Math.max(lista.length - 1, 0));
  const conCostos = lista.some((p) => p.cpp !== undefined);

  // La búsqueda vive en la URL: al volver de una ficha, el listado sigue igual
  useEffect(() => {
    const p = new URLSearchParams();
    if (q.trim()) p.set('q', q.trim());
    if (categoriaId) p.set('categoria', categoriaId);
    if (marcaId) p.set('marca', marcaId);
    if (estado !== 'ACTIVO') p.set('estado', estado);
    const t = setTimeout(() => window.history.replaceState(null, '', p.size ? `?${p.toString()}` : window.location.pathname), 300);
    return () => clearTimeout(t);
  }, [q, categoriaId, marcaId, estado]);

  useEffect(() => {
    tabla.current?.querySelector(`[data-indice="${indice}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [indice]);

  useAtajos({
    '/': () => buscador.current?.focus(),
    // En teclados en español «/» es Shift + 7
    'shift+/': () => buscador.current?.focus(),
    'alt+n': () => tienePermiso('catalogo:crear') && router.push('/inventario/productos/nuevo'),
  });

  const abrir = (id: string) => router.push(rutaProducto(id));

  /** Enter: un código exacto (escáner) abre su ficha aunque la búsqueda no haya respondido. */
  const confirmar = async () => {
    const texto = q.trim();
    setAviso(null);
    if (pareceCodigo(texto)) {
      try {
        const r = await api(`/catalogo/codigo/${encodeURIComponent(texto)}`, { esquema: LecturaCodigo });
        return abrir(r.producto.id);
      } catch (e) {
        if (!(e instanceof ErrorApi && e.estado === 404)) return setAviso(e instanceof Error ? e.message : 'No fue posible leer el código');
      }
    }
    const elegido = lista[indice];
    if (elegido && busqueda.listo) abrir(elegido.id);
    else if (busqueda.listo) setAviso(`Ningún producto coincide con «${texto}».`);
  };

  const onTecla = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (lista.length === 0) return;
      setActivo((indice + (e.key === 'ArrowDown' ? 1 : -1) + lista.length) % lista.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      void confirmar();
    } else if (e.key === 'Escape' && q) {
      e.preventDefault();
      setQ('');
    }
  };

  const categorias = (maestros.datos?.categorias ?? []).filter((c) => c.estado === 'ACTIVO');
  const marcas = (maestros.datos?.marcas ?? []).filter((m) => m.estado === 'ACTIVO');
  const hayFiltros = Boolean(q.trim() || categoriaId || marcaId || estado !== 'ACTIVO');

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Inventario y Compras', href: '/inventario' }, { titulo: 'Catálogo de productos' }]} />
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold text-nh-strong">Catálogo de productos</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">Busque por SKU, código de barras, nombre, marca, categoría o especificación técnica (RF-05).</p>
        </div>
        <IconButton etiqueta="Actualizar" onClick={busqueda.recargar} disabled={busqueda.cargando} className="text-nh-text hover:bg-white/5">
          <RefreshCw size={16} className={busqueda.cargando ? 'animate-spin' : undefined} />
        </IconButton>
        {tienePermiso('catalogo:crear') && (
          <Link href="/inventario/productos/nuevo" className="inline-flex">
            <Boton icono={<PackagePlus size={15} />} tabIndex={-1}>
              Nuevo producto
            </Boton>
          </Link>
        )}
      </header>

      <div className="grid gap-3 lg:grid-cols-[1fr_auto_auto_auto]">
        <div className="relative">
          <label htmlFor="buscar-producto" className="sr-only">Buscar producto</label>
          <Search size={16} className="pointer-events-none absolute inset-y-0 left-3 my-auto text-nh-muted" aria-hidden />
          <input
            id="buscar-producto"
            ref={buscador}
            autoFocus
            role="combobox"
            aria-expanded={lista.length > 0}
            aria-controls="resultados-productos"
            aria-activedescendant={lista[indice] ? `producto-${lista[indice].id}` : undefined}
            autoComplete="off"
            spellCheck={false}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setActivo(0);
              setAviso(null);
            }}
            onKeyDown={onTecla}
            placeholder="Cable 12 awg, tubo pvc 1/2, 7702004…"
            className="h-10 w-full rounded-md border border-nh-border bg-nh-canvas pl-9 pr-24 text-sm text-nh-strong outline-none placeholder:text-nh-muted/70 focus:border-nh-primary-bright focus:ring-1 focus:ring-nh-primary-bright"
          />
          <span className="pointer-events-none absolute inset-y-0 right-3 hidden items-center gap-1 text-[11px] text-nh-muted sm:flex">
            <Barcode size={14} aria-hidden /> <Kbd>/</Kbd>
          </span>
        </div>
        <Selector
          etiqueta="Categoría"
          className="lg:w-64 [&_label]:sr-only"
          vacia="Todas las categorías"
          opciones={categorias.map((c) => ({ valor: c.id, etiqueta: c.ruta }))}
          value={categoriaId}
          onChange={(e) => {
            setCategoriaId(e.target.value);
            setActivo(0);
          }}
        />
        <Selector
          etiqueta="Marca"
          className="lg:w-48 [&_label]:sr-only"
          vacia="Todas las marcas"
          opciones={marcas.map((m) => ({ valor: m.id, etiqueta: m.nombre }))}
          value={marcaId}
          onChange={(e) => {
            setMarcaId(e.target.value);
            setActivo(0);
          }}
        />
        <Selector
          etiqueta="Estado"
          className="lg:w-44 [&_label]:sr-only"
          opciones={[
            { valor: 'ACTIVO', etiqueta: 'Solo activos' },
            { valor: 'DESCONTINUADO', etiqueta: 'Descontinuados' },
            { valor: 'INACTIVO', etiqueta: 'Inactivos' },
            { valor: 'TODOS', etiqueta: 'Todos los estados' },
          ]}
          value={estado}
          onChange={(e) => {
            setEstado(e.target.value as Estado);
            setActivo(0);
          }}
        />
      </div>

      {(busqueda.error ?? maestros.error) && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{busqueda.error ?? maestros.error}</Alerta>}
      {aviso && <Alerta tono="alerta" icono={<AlertTriangle size={15} />}>{aviso}</Alerta>}

      <Card
        icono={<Boxes size={20} strokeWidth={1.75} />}
        titulo={busqueda.listo ? `${lista.length}${busqueda.hayMas ? '+' : ''} producto${lista.length === 1 ? '' : 's'}` : 'Buscando…'}
        descripcion={q.trim() ? `Coincidencias con «${q.trim()}»; primero los códigos y SKU exactos.` : 'Catálogo ordenado alfabéticamente.'}
        extra={
          <span className="hidden items-center gap-1.5 text-[11px] text-nh-muted md:flex">
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd> elegir <Kbd>Enter</Kbd> abrir
            {tienePermiso('catalogo:crear') && (
              <>
                <Kbd>{etiquetaCombo('alt+n')}</Kbd> nuevo
              </>
            )}
          </span>
        }
      >
        {busqueda.listo && lista.length === 0 && (
          <div className="py-10 text-center text-[13px] text-nh-muted">
            <p>{hayFiltros ? 'Ningún producto coincide con la búsqueda.' : 'El catálogo aún no tiene productos.'}</p>
            {tienePermiso('catalogo:crear') && (
              <Link href="/inventario/productos/nuevo" className="mt-2 inline-block text-nh-primary-bright hover:underline">
                Registrar un producto
              </Link>
            )}
          </div>
        )}
        {lista.length > 0 && (
          <div className={cn('-mx-4 overflow-x-auto transition-opacity', busqueda.cargando && 'opacity-70')}>
            <table className="w-full min-w-980px text-left text-[12px] tabular-nums">
              <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                <tr>
                  <th scope="col" className={th}>SKU</th>
                  <th scope="col" className={th}>Producto</th>
                  <th scope="col" className={th}>Categoría</th>
                  <th scope="col" className={th}>Código</th>
                  <th scope="col" className={cn(th, 'text-center')}>UM</th>
                  <th scope="col" className={cn(th, 'text-right')}>IVA</th>
                  {conCostos && <th scope="col" className={cn(th, 'text-right')}>Costo prom.</th>}
                  <th scope="col" className={th}>Estado</th>
                </tr>
              </thead>
              <tbody ref={tabla} id="resultados-productos" role="listbox" aria-label="Productos" className="divide-y divide-nh-border">
                {lista.map((p, n) => (
                  <tr
                    key={p.id}
                    id={`producto-${p.id}`}
                    data-indice={n}
                    role="option"
                    aria-selected={n === indice}
                    onMouseMove={() => n !== indice && setActivo(n)}
                    onClick={() => abrir(p.id)}
                    className={cn('cursor-pointer text-nh-text', n === indice ? 'bg-nh-active' : 'hover:bg-white/0.03', p.estado !== 'ACTIVO' && 'opacity-60')}
                  >
                    <td className={cn(td, 'whitespace-nowrap font-mono font-semibold text-nh-strong')}>{p.sku}</td>
                    <td className={cn(td, 'max-w-340px')}>
                      <Link href={rutaProducto(p.id)} tabIndex={-1} className="block truncate text-nh-strong hover:underline" onClick={(e) => e.stopPropagation()}>
                        {p.nombre}
                      </Link>
                      <p className="flex items-center gap-1.5 truncate text-[11px] text-nh-muted">
                        {[p.marca?.nombre, p.referenciaFabricante && `Ref. ${p.referenciaFabricante}`].filter(Boolean).join(' · ') || '—'}
                        {p.esKit && <Layers size={11} className="shrink-0 text-nh-primary-bright" aria-label="Kit" />}
                        {p.controlaSerie && <ShieldCheck size={11} className="shrink-0 text-nh-primary-bright" aria-label="Controla serie" />}
                      </p>
                    </td>
                    <td className={cn(td, 'max-w-260px truncate text-nh-muted')} title={p.categoria.ruta}>{p.categoria.ruta}</td>
                    <td className={cn(td, 'whitespace-nowrap font-mono')}>{p.codigoPrincipal ?? <span className="text-nh-muted">—</span>}</td>
                    <td className={cn(td, 'text-center font-mono')}>{p.unidadBase.codigo}</td>
                    <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>{p.impuesto ? formatoPorcentaje(p.impuesto.tarifaPct) : '—'}</td>
                    {conCostos && <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>{p.cpp !== undefined ? formatoPesos(p.cpp) : '—'}</td>}
                    <td className={td}>
                      <Badge tono={ESTADOS_PRODUCTO[p.estado].tono}>{ESTADOS_PRODUCTO[p.estado].etiqueta}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {busqueda.hayMas && (
          <div className="pt-3 text-center">
            <Boton variante="secundario" onClick={busqueda.cargarMas} cargando={busqueda.cargando}>
              Cargar más resultados
            </Boton>
          </div>
        )}
      </Card>
    </div>
  );
}