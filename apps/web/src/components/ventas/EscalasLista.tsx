'use client';

import { useState } from 'react';
import { AlertTriangle, Percent, Plus, Trash2 } from 'lucide-react';
import { type AlcanceEscala, type Categoria, type EscalaDescuento, EscalasDescuento, IdCreado, NuevaEscala } from '@nohemi/contracts';
import { Alerta, Boton, Campo, Card, IconButton, Selector, cn } from '@nohemi/ui';
import { SelectorProducto } from '@/components/catalogo/SelectorProducto';
import { DialogoConfirmacion } from '@/components/comun/DialogoConfirmacion';
import { useRecurso } from '@/hooks/useRecurso';
import { api } from '@/lib/api';
import { formatoCantidad, formatoPorcentaje } from '@/lib/catalogo';
import { normalizarNumero } from '@/lib/compras';
import { erroresDeApi, erroresPorCampo } from '@/lib/formularios';

const th = 'px-2 py-2 text-left font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-middle first:pl-4 last:pr-4';
const ALCANCES: readonly { valor: AlcanceEscala; etiqueta: string }[] = [
  { valor: 'PRODUCTO', etiqueta: 'Un producto' },
  { valor: 'CATEGORIA', etiqueta: 'Una categoría (con subcategorías)' },
  { valor: 'LISTA', etiqueta: 'Toda la lista' },
];

/**
 * Descuentos por volumen de la lista. Al vender se usa el alcance más específico que tenga
 * escalas (producto, categoría más cercana, toda la lista) y el tramo más alto alcanzado; nunca
 * por debajo del margen mínimo.
 */
export function EscalasLista({ listaId, editable, categorias, onCambio }: { listaId: string; editable: boolean; categorias: readonly Categoria[]; onCambio: () => void }) {
  const escalas = useRecurso(`/ventas/listas/${listaId}/escalas`, EscalasDescuento);
  const [alcance, setAlcance] = useState<AlcanceEscala>('CATEGORIA');
  const [producto, setProducto] = useState<{ id: string; sku: string; unidad: string } | null>(null);
  const [categoriaId, setCategoriaId] = useState('');
  const [minima, setMinima] = useState('');
  const [descuento, setDescuento] = useState('');
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [eliminar, setEliminar] = useState<EscalaDescuento | null>(null);

  const agregar = async () => {
    const d = NuevaEscala.safeParse({
      alcance,
      productoId: alcance === 'PRODUCTO' ? (producto?.id ?? null) : null,
      categoriaId: alcance === 'CATEGORIA' ? categoriaId || null : null,
      cantidadMinimaBase: normalizarNumero(minima),
      descuentoPct: descuento.replace(',', '.'),
    });
    if (!d.success) {
      setErrores(erroresPorCampo(d.error.issues));
      return;
    }
    setErrores({});
    setGeneral(null);
    try {
      await api(`/ventas/listas/${listaId}/escalas`, { metodo: 'POST', cuerpo: d.data, esquema: IdCreado });
      setMinima('');
      setDescuento('');
      onCambio();
      await escalas.recargar();
    } catch (e) {
      const r = erroresDeApi(e);
      setErrores(r.campos);
      setGeneral(r.general);
    }
  };
  const alcanceDe = (e: EscalaDescuento) =>
    e.producto ? (
      <>
        <span className="font-mono font-semibold text-nh-strong">{e.producto.sku}</span> <span className="text-nh-muted">{e.producto.nombre}</span>
      </>
    ) : e.categoria ? (
      <span className="text-nh-strong">{e.categoria.ruta}</span>
    ) : (
      <span className="text-nh-strong">Toda la lista</span>
    );

  return (
    <Card icono={<Percent size={20} strokeWidth={1.75} />} titulo="Descuentos por volumen" descripcion="Desde una cantidad en la unidad base del producto (por ejemplo, desde 100 bultos o 500 metros).">
      <div className="space-y-4">
        {escalas.datos && escalas.datos.length === 0 && <p className="text-[13px] text-nh-muted">Esta lista no tiene descuentos por volumen.</p>}
        {(escalas.datos ?? []).length > 0 && (
          <div className="-mx-4 overflow-x-auto">
            <table className="w-full min-w-560px text-[12px] tabular-nums">
              <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                <tr>
                  <th scope="col" className={th}>Aplica a</th>
                  <th scope="col" className={cn(th, 'text-right')}>Desde</th>
                  <th scope="col" className={cn(th, 'text-right')}>Descuento</th>
                  <th scope="col" className={cn(th, 'w-12')}>
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-nh-border">
                {(escalas.datos ?? []).map((e) => (
                  <tr key={e.id} className="text-nh-text">
                    <td className={td}>{alcanceDe(e)}</td>
                    <td className={cn(td, 'text-right font-mono')}>
                      {formatoCantidad(e.cantidadMinimaBase)} {e.producto?.unidadBase ?? 'unid. base'}
                    </td>
                    <td className={cn(td, 'text-right font-mono font-semibold text-nh-strong')}>{formatoPorcentaje(e.descuentoPct)}</td>
                    <td className={cn(td, 'text-right')}>
                      {editable && (
                        <IconButton etiqueta="Eliminar descuento" onClick={() => setEliminar(e)} className="text-nh-muted hover:bg-white/5 hover:text-nh-danger">
                          <Trash2 size={15} />
                        </IconButton>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {editable && (
          <div className="space-y-3 rounded-md border border-nh-border p-3">
            <p className="text-[12px] font-medium text-nh-text">Agregar descuento</p>
            {general && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{general}</Alerta>}
            <div className="grid gap-3 md:grid-cols-[1fr_1fr_140px_120px_auto] md:items-end">
              <Selector etiqueta="Aplica a" value={alcance} opciones={ALCANCES} onChange={(e) => setAlcance(e.target.value as AlcanceEscala)} />
              {alcance === 'PRODUCTO' ? (
                <div>
                  <SelectorProducto
                    etiqueta="Producto"
                    placeholder="SKU o nombre…"
                    onElegir={(p) => setProducto({ id: p.id, sku: p.sku, unidad: p.unidadBase.codigo })}
                  />
                  {producto && <p className="mt-1 font-mono text-[11px] text-nh-strong">{producto.sku}</p>}
                  {errores.productoId && <p className="mt-1 text-[11px] text-nh-danger">{errores.productoId}</p>}
                </div>
              ) : alcance === 'CATEGORIA' ? (
                <Selector
                  etiqueta="Categoría"
                  value={categoriaId}
                  vacia="Seleccione…"
                  error={errores.categoriaId}
                  onChange={(e) => setCategoriaId(e.target.value)}
                  opciones={categorias.filter((c) => c.estado === 'ACTIVO').map((c) => ({ valor: c.id, etiqueta: c.ruta }))}
                />
              ) : (
                <p className="pb-2 text-[12px] text-nh-muted">Todos los productos de la lista.</p>
              )}
              <Campo etiqueta={`Desde (${producto && alcance === 'PRODUCTO' ? producto.unidad : 'unid. base'})`} inputMode="decimal" value={minima} error={errores.cantidadMinimaBase} onChange={(e) => setMinima(e.target.value)} />
              <Campo etiqueta="Descuento %" inputMode="decimal" value={descuento} error={errores.descuentoPct} onChange={(e) => setDescuento(e.target.value)} />
              <Boton icono={<Plus size={15} />} onClick={() => void agregar()}>
                Agregar
              </Boton>
            </div>
          </div>
        )}
      </div>
      {eliminar && (
        <DialogoConfirmacion
          titulo="Eliminar descuento por volumen"
          textoConfirmar="Eliminar"
          peligroso
          onConfirmar={async () => {
            try {
              await api(`/ventas/listas/${listaId}/escalas/${eliminar.id}`, { metodo: 'DELETE' });
            } catch (e) {
              throw new Error(erroresDeApi(e).general ?? 'No fue posible eliminar el descuento');
            }
            setEliminar(null);
            onCambio();
            await escalas.recargar();
          }}
          onCancelar={() => setEliminar(null)}
        >
          <p>
            {formatoPorcentaje(eliminar.descuentoPct)} desde {formatoCantidad(eliminar.cantidadMinimaBase)}. Las ventas ya hechas no cambian.
          </p>
        </DialogoConfirmacion>
      )}
    </Card>
  );
}