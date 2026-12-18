'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, RefreshCw, ScrollText } from 'lucide-react';
import { ACCIONES_SUPERVISADAS, type EstadoAprobacion, ListaAprobaciones, type RegistroAprobacion } from '@nohemi/contracts';
import { Alerta, Badge, type BadgeTono, Card, IconButton } from '@nohemi/ui';
import { api } from '@/lib/api';

const TONO_ESTADO: Record<EstadoAprobacion, { tono: BadgeTono; texto: string }> = {
  EMITIDA: { tono: 'primario', texto: 'Emitida' },
  CONSUMIDA: { tono: 'exito', texto: 'Usada' },
  VENCIDA: { tono: 'neutro', texto: 'Vencida' },
  RECHAZADA: { tono: 'peligro', texto: 'Rechazada' },
};

const fecha = new Intl.DateTimeFormat('es-CO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
const tituloAccion = (codigo: string) => (ACCIONES_SUPERVISADAS as Record<string, { titulo: string }>)[codigo]?.titulo ?? codigo;

/** RF-01 salidas: registro inmutable de cada autorización con solicitante y aprobador. */
export function RegistroAutorizaciones() {
  const [filas, setFilas] = useState<RegistroAprobacion[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      setFilas((await api('/autorizaciones?limite=50', { esquema: ListaAprobaciones })).elementos);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No fue posible cargar el registro');
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  return (
    <Card
      icono={<ScrollText size={20} strokeWidth={1.75} />}
      titulo="Autorizaciones de supervisor"
      descripcion="Últimas 50 autorizaciones emitidas. Los intentos rechazados quedan en la bitácora de auditoría."
      extra={
        <IconButton etiqueta="Actualizar registro" onClick={() => void cargar()} disabled={cargando}>
          <RefreshCw size={15} className={cargando ? 'animate-spin' : undefined} />
        </IconButton>
      }
    >
      {error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{error}</Alerta>}
      {filas && filas.length === 0 && <p className="py-6 text-center text-[13px] text-nh-muted">Aún no se han emitido autorizaciones.</p>}
      {filas && filas.length > 0 && (
        <div className="-mx-4 overflow-x-auto">
          <table className="w-full min-w-760px text-left text-[12px] tabular-nums">
            <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
              <tr>
                <th scope="col" className="px-4 py-2 font-medium">Fecha</th>
                <th scope="col" className="px-2 py-2 font-medium">Acción</th>
                <th scope="col" className="px-2 py-2 font-medium">Documento</th>
                <th scope="col" className="px-2 py-2 font-medium">Motivo</th>
                <th scope="col" className="px-2 py-2 font-medium">Solicitó → Autorizó</th>
                <th scope="col" className="px-2 py-2 font-medium">Terminal</th>
                <th scope="col" className="px-4 py-2 font-medium">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-nh-border">
              {filas.map((f) => (
                <tr key={f.id} className="text-nh-text hover:bg-white/0.02">
                  <td className="whitespace-nowrap px-4 py-2 font-mono text-nh-muted">{fecha.format(new Date(f.emitidaEn))}</td>
                  <td className="px-2 py-2 font-medium text-nh-strong">{tituloAccion(f.accion)}</td>
                  <td className="px-2 py-2 font-mono">{f.recurso ?? '—'}</td>
                  <td className="max-w-220px truncate px-2 py-2" title={f.motivo ?? undefined}>{f.motivo ?? '—'}</td>
                  <td className="whitespace-nowrap px-2 py-2 font-mono">
                    {f.solicitante} <span className="text-nh-muted">→</span> {f.aprobador}
                  </td>
                  <td className="px-2 py-2 font-mono">{f.terminal ?? '—'}</td>
                  <td className="px-4 py-2">
                    <Badge tono={TONO_ESTADO[f.estado].tono}>{TONO_ESTADO[f.estado].texto}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}