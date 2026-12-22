'use client';

import { History } from 'lucide-react';
import { HistorialPrecio } from '@nohemi/contracts';
import { Boton, Dialogo } from '@nohemi/ui';
import { useRecurso } from '@/hooks/useRecurso';
import { formatoPesos } from '@/lib/formato';
import { formatoFechaHora } from '@/lib/inventario';
import { NOMBRES_ORIGEN_PRECIO, conIvaDesde } from '@/lib/precios';

/** Quién cambió el precio de una presentación, cuándo y cómo (el historial es inmutable). */
export function DialogoHistorialPrecio({ listaId, productoUnidadId, titulo, ivaPct, onCerrar }: { listaId: string; productoUnidadId: string; titulo: string; ivaPct: string; onCerrar: () => void }) {
  const h = useRecurso(`/ventas/listas/${listaId}/historial/${productoUnidadId}`, HistorialPrecio);
  const precio = (v: string | null) => (v === null ? <span className="text-nh-muted">sin precio</span> : <span className="font-mono">{formatoPesos(conIvaDesde(v, ivaPct))}</span>);
  return (
    <Dialogo
      titulo={`Historial · ${titulo}`}
      descripcion="Precios con IVA. Los últimos 50 cambios."
      icono={<History size={18} />}
      onCerrar={onCerrar}
      pie={
        <Boton variante="secundario" onClick={onCerrar}>
          Cerrar
        </Boton>
      }
    >
      {h.datos && h.datos.length === 0 && <p className="py-4 text-center text-[13px] text-nh-muted">Sin cambios registrados.</p>}
      <ol className="max-h-80 space-y-2 overflow-y-auto text-[12px] tabular-nums">
        {(h.datos ?? []).map((x) => (
          <li key={`${x.en}-${x.precioNuevo}`} className="rounded border border-nh-border p-2">
            <p className="flex flex-wrap items-center gap-2">
              {precio(x.precioAnterior)} <span className="text-nh-muted">→</span> {precio(x.precioNuevo)}
            </p>
            <p className="text-[11px] text-nh-muted">
              {NOMBRES_ORIGEN_PRECIO[x.origen]} · {x.usuario} · <span className="font-mono">{formatoFechaHora(x.en)}</span>
            </p>
          </li>
        ))}
      </ol>
    </Dialogo>
  );
}