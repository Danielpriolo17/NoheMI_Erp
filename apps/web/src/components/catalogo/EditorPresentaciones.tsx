'use client';

import { Lock, Plus, Trash2 } from 'lucide-react';
import type { UnidadMedida } from '@nohemi/contracts';
import { Boton, Casilla, IconButton, cn } from '@nohemi/ui';
import { formatoCantidad, normalizarDecimal } from '@/lib/catalogo';
import { EntradaCodigos } from './EntradaCodigos';

export interface FilaPresentacion {
  /** Clave estable de React (id existente o temporal). */
  readonly clave: string;
  readonly id?: string;
  readonly unidadId: string;
  readonly factor: string;
  readonly esCompra: boolean;
  readonly esVenta: boolean;
  readonly predeterminadaVenta: boolean;
  readonly estado: 'ACTIVO' | 'INACTIVO';
  readonly codigos: readonly string[];
  readonly esBase: boolean;
  /** Ya usada en documentos: su factor no cambia. */
  readonly enUso: boolean;
}

interface Props {
  filas: readonly FilaPresentacion[];
  unidades: readonly UnidadMedida[];
  unidadBase: UnidadMedida | undefined;
  pesoKgBase: string;
  onCambiar: (filas: FilaPresentacion[]) => void;
  errores: Readonly<Record<string, string>>;
  /** Unidades, factores y usos bloqueados (solo lectura o rol de bodega). */
  bloqueadoComercial: boolean;
  /** Códigos de barras bloqueados (solo lectura). */
  bloqueadoCodigos: boolean;
  /** Un kit no se compra: se compran sus componentes (RF-07). */
  esKit?: boolean;
}

const th = 'px-2 py-2 text-left font-medium first:pl-3 last:pr-3';
const td = 'px-2 py-2 align-top first:pl-3 last:pr-3';
const entrada =
  'h-9 w-full rounded-md border bg-nh-canvas px-2 text-[13px] text-nh-strong outline-none focus:border-nh-primary-bright focus:ring-1 focus:ring-nh-primary-bright disabled:cursor-not-allowed disabled:opacity-60';

let secuencia = 0;
export const claveNueva = () => `nueva-${++secuencia}`;

/** RF-06 · Presentaciones de compra y venta con su factor a la unidad base y sus códigos. */
export function EditorPresentaciones({ filas, unidades, unidadBase, pesoKgBase, onCambiar, errores, bloqueadoComercial, bloqueadoCodigos, esKit = false }: Props) {
  const cambiar = (i: number, parcial: Partial<FilaPresentacion>) =>
    onCambiar(
      filas.map((f, n) => {
        if (n === i) return { ...f, ...parcial };
        // Solo una predeterminada de venta
        return parcial.predeterminadaVenta ? { ...f, predeterminadaVenta: false } : f;
      }),
    );
  const usadas = new Set(filas.map((f) => f.unidadId));
  const libres = unidades.filter((u) => !usadas.has(u.id));
  const unidad = (id: string) => unidades.find((u) => u.id === id);
  const errorGeneral = errores.presentaciones;

  const agregar = () =>
    onCambiar([
      ...filas,
      { clave: claveNueva(), unidadId: libres[0]?.id ?? '', factor: '', esCompra: !esKit, esVenta: esKit, predeterminadaVenta: false, estado: 'ACTIVO', codigos: [], esBase: false, enUso: false },
    ]);

  return (
    <div className="space-y-3">
      {!unidadBase && <p className="rounded-md border border-dashed border-nh-border px-3 py-6 text-center text-[13px] text-nh-muted">Seleccione primero la unidad base del inventario.</p>}
      {unidadBase && (
        <div className="-mx-4 overflow-x-auto">
          <table className="w-full min-w-920px text-[12px] tabular-nums">
            <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
              <tr>
                <th scope="col" className={cn(th, 'w-40')}>Unidad</th>
                <th scope="col" className={cn(th, 'w-32')}>Factor</th>
                <th scope="col" className={cn(th, 'w-44')}>Equivalencia</th>
                <th scope="col" className={cn(th, 'w-36')}>Uso</th>
                <th scope="col" className={cn(th, 'text-center')}>Predet.</th>
                <th scope="col" className={th}>Códigos de barras</th>
                <th scope="col" className={th}><span className="sr-only">Acciones</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-nh-border">
              {filas.map((f, i) => {
                const u = unidad(f.unidadId);
                const err = (campo: string) => errores[`presentaciones.${i}.${campo}`];
                const erroresCodigos = Object.fromEntries(
                  Object.entries(errores)
                    .filter(([k]) => k.startsWith(`presentaciones.${i}.codigos.`))
                    .map(([k, m]) => [Number(k.split('.')[3]), m]),
                );
                const inactiva = f.estado === 'INACTIVO';
                const factorValido = Number(f.factor) > 0;
                return (
                  <tr key={f.clave} className={cn('text-nh-text', inactiva && 'opacity-55')}>
                    <td className={td}>
                      {f.esBase || f.id ? (
                        <p className="flex h-9 items-center gap-1.5 font-mono font-semibold text-nh-strong">
                          {u?.codigo ?? '—'}
                          {f.esBase && <span className="rounded bg-nh-primary/15 px-1.5 py-0.5 font-sans text-[10px] font-medium text-nh-primary-bright">BASE</span>}
                        </p>
                      ) : (
                        <select
                          aria-label={`Unidad de la presentación ${i + 1}`}
                          value={f.unidadId}
                          disabled={bloqueadoComercial}
                          onChange={(e) => cambiar(i, { unidadId: e.target.value })}
                          className={cn(entrada, err('unidadId') ? 'border-nh-danger' : 'border-nh-border')}
                        >
                          {!f.unidadId && <option value="">Unidad…</option>}
                          {[...(u ? [u] : []), ...libres].map((x) => (
                            <option key={x.id} value={x.id}>
                              {x.codigo} · {x.nombre}
                            </option>
                          ))}
                        </select>
                      )}
                      {u && !f.esBase && <p className="mt-0.5 truncate text-[11px] text-nh-muted">{u.nombre}</p>}
                      {err('unidadId') && <p className="mt-0.5 text-[11px] text-nh-danger">{err('unidadId')}</p>}
                    </td>
                    <td className={td}>
                      <div className="relative">
                        <input
                          aria-label={`Factor de la presentación ${i + 1}`}
                          inputMode="decimal"
                          value={f.esBase ? '1' : f.factor.replace('.', ',')}
                          disabled={f.esBase || f.enUso || bloqueadoComercial}
                          onChange={(e) => cambiar(i, { factor: normalizarDecimal(e.target.value) })}
                          placeholder="100"
                          className={cn(entrada, 'pr-7 text-right font-mono', err('factor') ? 'border-nh-danger' : 'border-nh-border')}
                        />
                        {(f.enUso || f.esBase) && <Lock size={12} className="absolute inset-y-0 right-2 my-auto text-nh-muted" aria-hidden />}
                      </div>
                      {f.enUso && !f.esBase && <p className="mt-0.5 text-[11px] text-nh-muted">Usada en documentos</p>}
                      {err('factor') && <p className="mt-0.5 text-[11px] text-nh-danger">{err('factor')}</p>}
                    </td>
                    <td className={cn(td, 'pt-4 font-mono text-[12px]')}>
                      {u && factorValido ? (
                        <>
                          <p className="text-nh-strong">
                            1 {u.codigo} = {formatoCantidad(f.factor)} {unidadBase.codigo}
                          </p>
                          {Number(pesoKgBase) > 0 && <p className="text-[11px] text-nh-muted">{formatoCantidad((Number(pesoKgBase) * Number(f.factor)).toFixed(3))} kg</p>}
                        </>
                      ) : (
                        <span className="text-nh-muted">—</span>
                      )}
                    </td>
                    <td className={cn(td, 'space-y-1.5 pt-3')}>
                      <Casilla etiqueta="Compra" checked={f.esCompra} disabled={bloqueadoComercial || inactiva || esKit} onChange={(e) => cambiar(i, { esCompra: e.target.checked })} />
                      {err('esCompra') && <p className="text-[11px] text-nh-danger">{err('esCompra')}</p>}
                      <Casilla
                        etiqueta="Venta"
                        checked={f.esVenta}
                        disabled={bloqueadoComercial || inactiva}
                        onChange={(e) => cambiar(i, { esVenta: e.target.checked, ...(e.target.checked ? {} : { predeterminadaVenta: false }) })}
                      />
                    </td>
                    <td className={cn(td, 'pt-3 text-center')}>
                      <input
                        type="radio"
                        name="predeterminada-venta"
                        aria-label={`Presentación de venta predeterminada: ${u?.codigo ?? i + 1}`}
                        checked={f.predeterminadaVenta}
                        disabled={bloqueadoComercial || !f.esVenta || inactiva}
                        onChange={() => cambiar(i, { predeterminadaVenta: true })}
                        className="size-4 cursor-pointer accent-nh-primary-bright disabled:cursor-not-allowed"
                      />
                      {err('predeterminadaVenta') && <p className="mt-0.5 text-[11px] text-nh-danger">{err('predeterminadaVenta')}</p>}
                    </td>
                    <td className={cn(td, 'min-w-260px')}>
                      <EntradaCodigos
                        etiqueta={`Códigos de barras de ${u?.codigo ?? `la presentación ${i + 1}`}`}
                        codigos={f.codigos}
                        errores={erroresCodigos}
                        disabled={bloqueadoCodigos || inactiva}
                        onCambiar={(codigos) => cambiar(i, { codigos })}
                      />
                    </td>
                    <td className={cn(td, 'pt-2.5 text-right')}>
                      {!f.esBase && !bloqueadoComercial && !f.id && (
                        <IconButton etiqueta="Quitar presentación" onClick={() => onCambiar(filas.filter((_, n) => n !== i))} className="text-nh-muted hover:bg-white/5 hover:text-nh-danger">
                          <Trash2 size={15} />
                        </IconButton>
                      )}
                      {!f.esBase && !bloqueadoComercial && f.id && (
                        <Boton
                          variante="fantasma"
                          className="h-8 px-2 text-[12px]"
                          onClick={() => cambiar(i, inactiva ? { estado: 'ACTIVO' } : { estado: 'INACTIVO', predeterminadaVenta: false })}
                        >
                          {inactiva ? 'Reactivar' : 'Inactivar'}
                        </Boton>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {errorGeneral && <p className="text-[12px] text-nh-danger">{errorGeneral}</p>}
      {unidadBase && !bloqueadoComercial && (
        <Boton variante="secundario" icono={<Plus size={15} />} onClick={agregar} disabled={libres.length === 0 || filas.length >= 15}>
          Agregar presentación
        </Boton>
      )}
    </div>
  );
}