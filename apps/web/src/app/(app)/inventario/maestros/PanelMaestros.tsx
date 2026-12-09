'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CornerDownRight, FolderTree, Percent, Plus, RefreshCw, Ruler, Search, Tag } from 'lucide-react';
import { type Categoria, MaestrosCatalogo, type Marca, NIVELES_CATEGORIA } from '@nohemi/contracts';
import { Alerta, Badge, Boton, Card, Casilla, IconButton, cn } from '@nohemi/ui';
import { FormCategoria } from '@/components/catalogo/FormCategoria';
import { FormMarca } from '@/components/catalogo/FormMarca';
import { FormUnidad } from '@/components/catalogo/FormUnidad';
import { Migas } from '@/components/comun/Migas';
import { useRecurso } from '@/hooks/useRecurso';
import { formatoPorcentaje } from '@/lib/catalogo';
import { formatoEntero } from '@/lib/formato';
import { useSesion } from '@/lib/sesion/SesionProvider';

const th = 'px-2 py-2 font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 first:pl-4 last:pr-4';
const normalizar = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

type Edicion =
  | { tipo: 'categoria'; categoria: Categoria | null; padreId?: string }
  | { tipo: 'marca'; marca: Marca | null }
  | { tipo: 'unidad' };

/** RF-05 / RF-06 · Árbol de categorías, marcas, unidades de medida e IVA. */
export function PanelMaestros() {
  const { tienePermiso, alcance } = useSesion();
  const maestros = useRecurso('/catalogo/maestros', MaestrosCatalogo);
  const [edicion, setEdicion] = useState<Edicion | null>(null);
  const [verInactivas, setVerInactivas] = useState(false);
  const [filtroMarcas, setFiltroMarcas] = useState('');
  const puedeCrear = tienePermiso('catalogo:crear');
  // La edición de alcance PROPIO (bodega) cubre solo datos logísticos del producto
  const puedeEditar = tienePermiso('catalogo:editar') && alcance('catalogo:editar') !== 'PROPIO';

  const datos = maestros.datos;
  const categorias = (datos?.categorias ?? []).filter((c) => verInactivas || c.estado === 'ACTIVO');
  const marcas = (datos?.marcas ?? []).filter((m) => (verInactivas || m.estado === 'ACTIVO') && normalizar(m.nombre).includes(normalizar(filtroMarcas.trim())));

  const terminar = () => {
    setEdicion(null);
    void maestros.recargar();
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Inventario y Compras', href: '/inventario' }, { titulo: 'Categorías, marcas y unidades' }]} />
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold text-nh-strong">Categorías, marcas y unidades</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">Maestros del catálogo y parámetros de control por categoría (RF-05, RF-06, CB-05).</p>
        </div>
        <Casilla etiqueta="Mostrar inactivas" checked={verInactivas} onChange={(e) => setVerInactivas(e.target.checked)} className="mb-1.5" />
        <IconButton etiqueta="Actualizar" onClick={() => void maestros.recargar()} disabled={maestros.cargando} className="text-nh-text hover:bg-white/5">
          <RefreshCw size={16} className={maestros.cargando ? 'animate-spin' : undefined} />
        </IconButton>
      </header>

      {maestros.error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{maestros.error}</Alerta>}

      <Card
        icono={<FolderTree size={20} strokeWidth={1.75} />}
        titulo="Árbol de categorías"
        descripcion={`Hasta ${NIVELES_CATEGORIA} niveles. Merma: tope de corte permitido · Margen: mínimo antes de alertar · Tolerancia: diferencia de conteo que exige reconteo.`}
        extra={
          puedeCrear && (
            <Boton variante="secundario" icono={<Plus size={15} />} onClick={() => setEdicion({ tipo: 'categoria', categoria: null })} disabled={!datos}>
              Nueva categoría
            </Boton>
          )
        }
      >
        {datos && categorias.length === 0 && <p className="py-6 text-center text-[13px] text-nh-muted">Aún no hay categorías. Cree la primera para poder registrar productos.</p>}
        {categorias.length > 0 && (
          <div className="-mx-4 overflow-x-auto">
            <table className="w-full min-w-860px text-left text-[12px] tabular-nums">
              <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                <tr>
                  <th scope="col" className={th}>Categoría</th>
                  <th scope="col" className={th}>Código</th>
                  <th scope="col" className={cn(th, 'text-right')}>Merma</th>
                  <th scope="col" className={cn(th, 'text-right')}>Margen</th>
                  <th scope="col" className={cn(th, 'text-right')}>Tolerancia</th>
                  <th scope="col" className={cn(th, 'text-right')}>Productos</th>
                  <th scope="col" className={th}>Estado</th>
                  <th scope="col" className={th}><span className="sr-only">Acciones</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-nh-border">
                {categorias.map((c) => (
                  <tr key={c.id} className={cn('text-nh-text', c.estado === 'INACTIVO' && 'opacity-50')}>
                    <td className={td}>
                      <span className="flex items-center gap-1.5" style={{ paddingLeft: `${(c.nivel - 1) * 20}px` }}>
                        {c.nivel > 1 && <CornerDownRight size={13} className="shrink-0 text-nh-muted" aria-hidden />}
                        <span className={cn(c.nivel === 1 ? 'font-semibold text-nh-strong' : 'text-nh-text')}>{c.nombre}</span>
                        <span className="sr-only">(nivel {c.nivel})</span>
                      </span>
                    </td>
                    <td className={cn(td, 'font-mono text-nh-muted')}>{c.codigo}</td>
                    <td className={cn(td, 'text-right font-mono')}>{Number(c.topeMermaPct) ? formatoPorcentaje(c.topeMermaPct) : '—'}</td>
                    <td className={cn(td, 'text-right font-mono')}>{Number(c.margenMinimoPct) ? formatoPorcentaje(c.margenMinimoPct) : '—'}</td>
                    <td className={cn(td, 'text-right font-mono')}>{Number(c.toleranciaConteoPct) ? formatoPorcentaje(c.toleranciaConteoPct) : '—'}</td>
                    <td className={cn(td, 'text-right font-mono')}>
                      {c.productos > 0 ? (
                        <Link href={`/inventario/productos?categoria=${c.id}`} className="text-nh-primary-bright hover:underline">
                          {formatoEntero(c.productos)}
                        </Link>
                      ) : (
                        '0'
                      )}
                    </td>
                    <td className={td}>
                      <Badge tono={c.estado === 'ACTIVO' ? 'exito' : 'neutro'}>{c.estado === 'ACTIVO' ? 'Activa' : 'Inactiva'}</Badge>
                    </td>
                    <td className={cn(td, 'whitespace-nowrap text-right')}>
                      {puedeCrear && c.estado === 'ACTIVO' && c.nivel < NIVELES_CATEGORIA && (
                        <Boton variante="fantasma" className="h-7 px-2 text-[12px]" onClick={() => setEdicion({ tipo: 'categoria', categoria: null, padreId: c.id })}>
                          + Subcategoría
                        </Boton>
                      )}
                      {puedeEditar && (
                        <Boton variante="fantasma" className="h-7 px-2 text-[12px]" onClick={() => setEdicion({ tipo: 'categoria', categoria: c })}>
                          Editar
                        </Boton>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="grid items-start gap-6 lg:grid-cols-3">
        <Card
          icono={<Tag size={20} strokeWidth={1.75} />}
          titulo="Marcas"
          descripcion={datos ? `${formatoEntero(datos.marcas.filter((m) => m.estado === 'ACTIVO').length)} activas` : undefined}
          extra={
            puedeCrear && (
              <Boton variante="secundario" icono={<Plus size={15} />} onClick={() => setEdicion({ tipo: 'marca', marca: null })} disabled={!datos}>
                Nueva
              </Boton>
            )
          }
        >
          <div className="relative mb-3">
            <Search size={14} className="pointer-events-none absolute inset-y-0 left-2.5 my-auto text-nh-muted" aria-hidden />
            <input
              aria-label="Filtrar marcas"
              value={filtroMarcas}
              onChange={(e) => setFiltroMarcas(e.target.value)}
              placeholder="Filtrar marcas…"
              className="h-8 w-full rounded-md border border-nh-border bg-nh-canvas pl-8 pr-2 text-[12px] text-nh-strong outline-none placeholder:text-nh-muted/70 focus:border-nh-primary-bright"
            />
          </div>
          {datos && marcas.length === 0 && <p className="py-4 text-center text-[12px] text-nh-muted">Sin marcas{filtroMarcas.trim() ? ' que coincidan' : ''}.</p>}
          <ul className="-mx-4 max-h-420px divide-y divide-nh-border overflow-y-auto border-y border-nh-border text-[12px]">
            {marcas.map((m) => (
              <li key={m.id} className={cn('flex items-center gap-2 px-4 py-1.5', m.estado === 'INACTIVO' && 'opacity-50')}>
                <span className="min-w-0 flex-1 truncate text-nh-strong">{m.nombre}</span>
                {m.estado === 'INACTIVO' && <Badge tono="neutro">Inactiva</Badge>}
                <span className="font-mono tabular-nums text-nh-muted" title="Productos">
                  {formatoEntero(m.productos)}
                </span>
                {puedeEditar && (
                  <Boton variante="fantasma" className="h-7 px-2 text-[12px]" onClick={() => setEdicion({ tipo: 'marca', marca: m })}>
                    Editar
                  </Boton>
                )}
              </li>
            ))}
          </ul>
        </Card>

        <Card
          icono={<Ruler size={20} strokeWidth={1.75} />}
          titulo="Unidades de medida"
          descripcion="Decimales: cuánto se puede fraccionar una cantidad."
          extra={
            puedeCrear && (
              <Boton variante="secundario" icono={<Plus size={15} />} onClick={() => setEdicion({ tipo: 'unidad' })} disabled={!datos}>
                Nueva
              </Boton>
            )
          }
        >
          <div className="-mx-4 max-h-460px overflow-y-auto">
            <table className="w-full text-left text-[12px] tabular-nums">
              <thead className="sticky top-0 border-y border-nh-border bg-nh-surface text-[11px] uppercase tracking-wider text-nh-muted">
                <tr>
                  <th scope="col" className={th}>Código</th>
                  <th scope="col" className={th}>Nombre</th>
                  <th scope="col" className={cn(th, 'text-right')}>Dec.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-nh-border">
                {(datos?.unidades ?? []).map((u) => (
                  <tr key={u.id} className="text-nh-text">
                    <td className={cn(td, 'py-1.5 font-mono font-semibold text-nh-strong')}>{u.codigo}</td>
                    <td className={cn(td, 'py-1.5')}>{u.nombre}</td>
                    <td className={cn(td, 'py-1.5 text-right font-mono')}>{u.decimales}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card icono={<Percent size={20} strokeWidth={1.75} />} titulo="Tarifas de IVA" descripcion="Vigentes para la facturación electrónica. Se asignan en la ficha de cada producto.">
          <ul className="-mx-4 divide-y divide-nh-border border-y border-nh-border text-[12px]">
            {(datos?.impuestos ?? []).map((i) => (
              <li key={i.id} className="flex items-center gap-2 px-4 py-2">
                <span className="w-20 shrink-0 font-mono text-nh-muted">{i.codigo}</span>
                <span className="min-w-0 flex-1 truncate text-nh-strong">{i.nombre}</span>
                <span className="font-mono tabular-nums text-nh-strong">{formatoPorcentaje(i.tarifaPct)}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      {edicion?.tipo === 'categoria' && datos && (
        <FormCategoria categoria={edicion.categoria} padreInicial={edicion.padreId ?? null} categorias={datos.categorias} onGuardada={terminar} onCancelar={() => setEdicion(null)} />
      )}
      {edicion?.tipo === 'marca' && <FormMarca marca={edicion.marca} onGuardada={terminar} onCancelar={() => setEdicion(null)} />}
      {edicion?.tipo === 'unidad' && <FormUnidad onGuardada={terminar} onCancelar={() => setEdicion(null)} />}
    </div>
  );
}