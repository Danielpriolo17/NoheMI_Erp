'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowDown, ArrowUp, Link2, Repeat, X } from 'lucide-react';
import { MAX_RELACIONES, type ProductoRef, RelacionesProducto, type TipoRelacion } from '@nohemi/contracts';
import { Alerta, Badge, Card, IconButton, cn } from '@nohemi/ui';
import { useRecurso } from '@/hooks/useRecurso';
import { api } from '@/lib/api';
import { rutaProducto } from '@/lib/catalogo';
import { SelectorProducto } from './SelectorProducto';

interface Props {
  productoId: string;
  /** Puede vincular, ordenar y desvincular (edición comercial). */
  editable: boolean;
}

const TIPOS: readonly { tipo: TipoRelacion; clave: 'sustitutos' | 'complementarios'; titulo: string; ayuda: string; vacio: string }[] = [
  {
    tipo: 'SUSTITUTO',
    clave: 'sustitutos',
    titulo: 'Sustitutos',
    ayuda: 'Alternativa equivalente cuando no hay existencias. El vínculo es recíproco.',
    vacio: 'Sin sustitutos.',
  },
  {
    tipo: 'COMPLEMENTARIO',
    clave: 'complementarios',
    titulo: 'Complementarios',
    ayuda: 'Se sugieren al vender este producto (soldadura y limpiador con la tubería).',
    vacio: 'Sin complementarios.',
  },
];

/** RF-05 · Sustitutos y complementarios. Cada acción se guarda al instante. */
export function PanelRelaciones({ productoId, editable }: Props) {
  const relaciones = useRecurso(`/catalogo/productos/${productoId}/relaciones`, RelacionesProducto);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const ejecutar = async (accion: () => Promise<unknown>) => {
    setOcupado(true);
    setError(null);
    try {
      await accion();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No fue posible guardar el vínculo');
    }
    await relaciones.recargar();
    setOcupado(false);
  };

  const vincular = (tipo: TipoRelacion, relacionadoId: string) =>
    ejecutar(() => api(`/catalogo/productos/${productoId}/relaciones`, { metodo: 'POST', cuerpo: { relacionadoId, tipo } }));
  const quitar = (tipo: TipoRelacion, relacionadoId: string) =>
    ejecutar(() => api(`/catalogo/productos/${productoId}/relaciones/${tipo}/${relacionadoId}`, { metodo: 'DELETE' }));
  const mover = (tipo: TipoRelacion, lista: readonly ProductoRef[], i: number, delta: number) => {
    const ids = lista.map((p) => p.id);
    const [x] = ids.splice(i, 1);
    ids.splice(i + delta, 0, x as string);
    return ejecutar(() => api(`/catalogo/productos/${productoId}/relaciones/${tipo}/orden`, { metodo: 'PUT', cuerpo: { ids } }));
  };

  const datos = relaciones.datos;
  const todos = new Set([productoId, ...(datos?.sustitutos ?? []).map((p) => p.id), ...(datos?.complementarios ?? []).map((p) => p.id)]);

  return (
    <Card icono={<Link2 size={20} strokeWidth={1.75} />} titulo="Sustitutos y complementarios" descripcion="Alternativas sin existencias y venta sugerida en mostrador.">
      {(error ?? relaciones.error) && (
        <Alerta tono="peligro" icono={<AlertTriangle size={15} />} className="mb-3">
          {error ?? relaciones.error}
        </Alerta>
      )}
      <div className={cn('grid gap-5 md:grid-cols-2', ocupado && 'pointer-events-none opacity-70')}>
        {TIPOS.map((t) => {
          const lista = datos?.[t.clave] ?? [];
          return (
            <section key={t.tipo} aria-labelledby={`rel-${t.tipo}`} className="space-y-2">
              <h3 id={`rel-${t.tipo}`} className="flex items-center gap-2 text-[13px] font-semibold text-nh-strong">
                {t.tipo === 'SUSTITUTO' && <Repeat size={14} className="text-nh-muted" aria-hidden />}
                {t.titulo}
                <span className="font-mono text-[11px] font-normal text-nh-muted">{lista.length}</span>
              </h3>
              <p className="text-[11px] text-nh-muted">{t.ayuda}</p>
              {datos && lista.length === 0 && <p className="text-[12px] text-nh-muted">{t.vacio}</p>}
              {lista.length > 0 && (
                <ol className="divide-y divide-nh-border rounded-md border border-nh-border">
                  {lista.map((p, i) => (
                    <li key={p.id} className="flex items-center gap-2 px-2.5 py-1.5 text-[12px]">
                      <span className="w-4 shrink-0 text-right font-mono text-[11px] text-nh-muted">{i + 1}</span>
                      <Link href={rutaProducto(p.id)} className="min-w-0 flex-1">
                        <span className="block truncate font-mono font-semibold text-nh-strong hover:underline">{p.sku}</span>
                        <span className="block truncate text-[11px] text-nh-muted">{p.nombre}</span>
                      </Link>
                      {p.estado !== 'ACTIVO' && <Badge tono="alerta">{p.estado === 'DESCONTINUADO' ? 'Descontinuado' : 'Inactivo'}</Badge>}
                      {editable && (
                        <span className="flex shrink-0 items-center">
                          <IconButton etiqueta={`Subir ${p.sku}`} disabled={i === 0} onClick={() => void mover(t.tipo, lista, i, -1)} className="size-7 text-nh-muted hover:bg-white/5">
                            <ArrowUp size={13} />
                          </IconButton>
                          <IconButton etiqueta={`Bajar ${p.sku}`} disabled={i === lista.length - 1} onClick={() => void mover(t.tipo, lista, i, 1)} className="size-7 text-nh-muted hover:bg-white/5">
                            <ArrowDown size={13} />
                          </IconButton>
                          <IconButton etiqueta={`Desvincular ${p.sku}`} onClick={() => void quitar(t.tipo, p.id)} className="size-7 text-nh-muted hover:bg-white/5 hover:text-nh-danger">
                            <X size={13} />
                          </IconButton>
                        </span>
                      )}
                    </li>
                  ))}
                </ol>
              )}
              {editable && datos && lista.length < MAX_RELACIONES && (
                <SelectorProducto
                  etiqueta={`Agregar ${t.titulo.toLowerCase()}`}
                  placeholder={`Agregar ${t.tipo === 'SUSTITUTO' ? 'sustituto' : 'complementario'}…`}
                  excluir={todos}
                  bloqueo={(p) => (p.estado === 'INACTIVO' ? 'Inactivo' : null)}
                  onElegir={(p) => void vincular(t.tipo, p.id)}
                />
              )}
            </section>
          );
        })}
      </div>
    </Card>
  );
}