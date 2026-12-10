'use client';

import Link from 'next/link';
import { Trash2 } from 'lucide-react';
import { MAX_COMPONENTES_KIT, type ProductoRef } from '@nohemi/contracts';
import { IconButton, cn } from '@nohemi/ui';
import { normalizarDecimal, rutaProducto } from '@/lib/catalogo';
import { SelectorProducto } from './SelectorProducto';

export interface FilaComponente {
  readonly producto: ProductoRef;
  /** Cantidad por kit en la unidad base del componente (punto decimal). */
  readonly cantidad: string;
}

interface Props {
  filas: readonly FilaComponente[];
  onCambiar: (filas: FilaComponente[]) => void;
  errores: Readonly<Record<string, string>>;
  /** Id del kit (no puede contenerse a sí mismo). */
  kitId: string | null;
  disabled: boolean;
}

const th = 'px-2 py-2 text-left font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-top first:pl-4 last:pr-4';

/** RF-07 · Lista de materiales del kit: cada venta descuenta estos productos del Kardex. */
export function EditorComponentes({ filas, onCambiar, errores, kitId, disabled }: Props) {
  const excluir = new Set([...filas.map((f) => f.producto.id), ...(kitId ? [kitId] : [])]);
  const cambiar = (i: number, cantidad: string) => onCambiar(filas.map((f, n) => (n === i ? { ...f, cantidad } : f)));

  return (
    <div className="space-y-3">
      {filas.length === 0 && (
        <p className="rounded-md border border-dashed border-nh-border px-3 py-5 text-center text-[13px] text-nh-muted">
          {disabled ? 'El kit no tiene componentes.' : 'Agregue al menos dos productos: el kit descuenta sus existencias al venderse.'}
        </p>
      )}
      {filas.length > 0 && (
        <div className="-mx-4 overflow-x-auto">
          <table className="w-full min-w-560px text-[12px] tabular-nums">
            <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
              <tr>
                <th scope="col" className={th}>Componente</th>
                <th scope="col" className={cn(th, 'w-40 text-right')}>Cantidad por kit</th>
                <th scope="col" className={cn(th, 'w-16')}>UM</th>
                <th scope="col" className={th}><span className="sr-only">Acciones</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-nh-border">
              {filas.map((f, i) => {
                const error = errores[`componentes.${i}.cantidad`] ?? errores[`componentes.${i}.productoId`];
                return (
                  <tr key={f.producto.id} className="text-nh-text">
                    <td className={td}>
                      <Link href={rutaProducto(f.producto.id)} className="font-mono font-semibold text-nh-strong hover:underline">
                        {f.producto.sku}
                      </Link>
                      <p className="truncate text-[11px] text-nh-muted">
                        {f.producto.nombre}
                        {f.producto.estado !== 'ACTIVO' && <span className="ml-1.5 text-nh-warning">· {f.producto.estado === 'INACTIVO' ? 'inactivo' : 'descontinuado'}</span>}
                      </p>
                    </td>
                    <td className={cn(td, 'text-right')}>
                      <input
                        aria-label={`Cantidad de ${f.producto.sku} por kit`}
                        inputMode="decimal"
                        value={f.cantidad.replace('.', ',')}
                        disabled={disabled}
                        onChange={(e) => cambiar(i, normalizarDecimal(e.target.value))}
                        className={cn(
                          'h-8 w-28 rounded-md border bg-nh-canvas px-2 text-right font-mono text-[13px] text-nh-strong outline-none focus:border-nh-primary-bright focus:ring-1 focus:ring-nh-primary-bright disabled:opacity-60',
                          error ? 'border-nh-danger' : 'border-nh-border',
                        )}
                      />
                      {error && <p className="mt-0.5 text-[11px] text-nh-danger">{error}</p>}
                    </td>
                    <td className={cn(td, 'pt-3.5 font-mono')}>{f.producto.unidadBase.codigo}</td>
                    <td className={cn(td, 'text-right')}>
                      {!disabled && (
                        <IconButton etiqueta={`Quitar ${f.producto.sku}`} onClick={() => onCambiar(filas.filter((_, n) => n !== i))} className="text-nh-muted hover:bg-white/5 hover:text-nh-danger">
                          <Trash2 size={15} />
                        </IconButton>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {errores.componentes && <p className="text-[12px] text-nh-danger">{errores.componentes}</p>}
      {!disabled && filas.length < MAX_COMPONENTES_KIT && (
        <SelectorProducto
          etiqueta="Agregar componente"
          placeholder="Agregar componente: SKU, código o nombre…"
          excluir={excluir}
          bloqueo={(p) => (p.esKit ? 'Es un kit' : p.estado === 'INACTIVO' ? 'Inactivo' : null)}
          onElegir={(p) =>
            onCambiar([
              ...filas,
              { producto: { id: p.id, sku: p.sku, nombre: p.nombre, estado: p.estado, unidadBase: p.unidadBase, codigoPrincipal: p.codigoPrincipal }, cantidad: '1' },
            ])
          }
        />
      )}
    </div>
  );
}