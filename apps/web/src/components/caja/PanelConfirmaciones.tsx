'use client';

import { useState } from 'react';
import { CheckCircle2, Landmark, XCircle } from 'lucide-react';
import { type PagoPorConfirmar, PagoPorConfirmar as EsquemaPago } from '@nohemi/contracts';
import { Alerta, AreaTexto, Badge, Boton, Card, Dialogo, cn } from '@nohemi/ui';
import { z } from 'zod';
import { useRecurso } from '@/hooks/useRecurso';
import { api } from '@/lib/api';
import { formatoPesos } from '@/lib/formato';
import { erroresDeApi } from '@/lib/formularios';
import { formatoFechaHora } from '@/lib/inventario';

const th = 'px-2 py-2 font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-middle first:pl-4 last:pr-4';

/** RF-18 · Tesorería: transferencias y cheques recibidos en caja que esperan verse en el banco. */
export function PanelConfirmaciones() {
  const lista = useRecurso('/caja/confirmaciones', z.array(EsquemaPago));
  const [rechazo, setRechazo] = useState<PagoPorConfirmar | null>(null);
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [enCurso, setEnCurso] = useState<string | null>(null);

  const decidir = async (p: PagoPorConfirmar, decision: 'CONFIRMAR' | 'RECHAZAR') => {
    setEnCurso(p.id);
    setError(null);
    try {
      await api(`/caja/confirmaciones/${p.id}`, { metodo: 'POST', cuerpo: { decision, motivo: decision === 'RECHAZAR' ? motivo : null } });
      setAviso(`${p.medio === 'CHEQUE' ? 'Cheque' : 'Transferencia'} ${p.referencia} ${decision === 'CONFIRMAR' ? 'confirmada' : 'rechazada'}.`);
      setRechazo(null);
      setMotivo('');
      await lista.recargar();
    } catch (e) {
      setError(erroresDeApi(e).general ?? 'No fue posible registrar la decisión');
    } finally {
      setEnCurso(null);
    }
  };

  const filas = lista.datos ?? [];
  return (
    <Card icono={<Landmark size={20} strokeWidth={1.75} />} titulo="Transferencias y cheques por confirmar" descripcion="Confírmelos al verlos en el banco. Quien recibió el pago no puede confirmarlo.">
      {error && !rechazo && <Alerta tono="peligro">{error}</Alerta>}
      {aviso && <Alerta tono="exito">{aviso}</Alerta>}
      {lista.datos && filas.length === 0 && <p className="py-6 text-center text-[13px] text-nh-muted">No hay pagos pendientes de confirmar.</p>}
      {filas.length > 0 && (
        <div className="-mx-4 overflow-x-auto">
          <table className="w-full min-w-760px text-left text-[12px] tabular-nums">
            <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
              <tr>
                <th scope="col" className={th}>Medio</th>
                <th scope="col" className={th}>Referencia</th>
                <th scope="col" className={th}>Factura</th>
                <th scope="col" className={th}>Recibió</th>
                <th scope="col" className={cn(th, 'text-right')}>Valor</th>
                <th scope="col" className={cn(th, 'text-right')}>Decisión</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-nh-border">
              {filas.map((p) => (
                <tr key={p.id} className="text-nh-text">
                  <td className={td}>
                    <Badge tono={p.medio === 'CHEQUE' ? 'alerta' : 'primario'}>{p.medio === 'CHEQUE' ? 'Cheque' : 'Transferencia'}</Badge>
                  </td>
                  <td className={td}>
                    <span className="font-mono text-nh-strong">{p.referencia}</span>
                    <span className="block text-[11px] text-nh-muted">{p.banco}</span>
                  </td>
                  <td className={td}>
                    <a href={`/imprimir/factura/${p.factura.id}`} target="_blank" rel="noreferrer" className="font-mono hover:underline">
                      {p.factura.documento}
                    </a>
                    <span className="block max-w-200px truncate text-[11px] text-nh-muted">{p.cliente}</span>
                  </td>
                  <td className={cn(td, 'text-[11px]')}>
                    {p.cajero} · {p.terminal}
                    <span className="block font-mono text-nh-muted">{formatoFechaHora(p.recibidoEn)}</span>
                  </td>
                  <td className={cn(td, 'whitespace-nowrap text-right font-mono font-semibold text-nh-strong')}>{formatoPesos(p.valor)}</td>
                  <td className={cn(td, 'whitespace-nowrap text-right')}>
                    <div className="inline-flex gap-1.5">
                      <Boton variante="secundario" icono={<CheckCircle2 size={14} />} cargando={enCurso === p.id} onClick={() => void decidir(p, 'CONFIRMAR')}>
                        Confirmar
                      </Boton>
                      <Boton variante="secundario" icono={<XCircle size={14} />} disabled={enCurso === p.id} onClick={() => (setRechazo(p), setError(null))}>
                        Rechazar
                      </Boton>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rechazo && (
        <Dialogo
          icono={<XCircle size={18} />}
          titulo={`Rechazar ${rechazo.referencia}`}
          descripcion={`${formatoPesos(rechazo.valor)} de ${rechazo.cliente} en la factura ${rechazo.factura.documento}. El faltante se resuelve con el cliente o en el cierre de caja.`}
          onCerrar={() => setRechazo(null)}
          bloqueado={enCurso === rechazo.id}
          pie={
            <>
              <Boton variante="secundario" onClick={() => setRechazo(null)}>
                Cancelar
              </Boton>
              <Boton variante="peligro" cargando={enCurso === rechazo.id} onClick={() => void decidir(rechazo, 'RECHAZAR')}>
                Rechazar
              </Boton>
            </>
          }
        >
          <AreaTexto etiqueta="Motivo" data-autofocus rows={3} value={motivo} error={error ?? undefined} placeholder="Ej.: la transferencia no aparece en el extracto" onChange={(e) => setMotivo(e.target.value)} />
        </Dialogo>
      )}
    </Card>
  );
}