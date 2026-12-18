import { AlertOctagon, AlertTriangle } from 'lucide-react';
import type { AlertaFiscal } from '@nohemi/contracts';
import { Alerta } from '@nohemi/ui';

/** Alertas preventivas de RF-03 (críticas primero, como las entrega la API). */
export function ListaAlertas({ alertas }: { alertas: readonly AlertaFiscal[] }) {
  if (alertas.length === 0) return null;
  return (
    <section aria-label="Alertas de numeración fiscal" className="space-y-2">
      {alertas.map((a) => (
        <Alerta
          key={a.clave}
          tono={a.severidad === 'CRITICA' ? 'peligro' : 'alerta'}
          icono={a.severidad === 'CRITICA' ? <AlertOctagon size={15} /> : <AlertTriangle size={15} />}
        >
          <p className="font-semibold">{a.titulo}</p>
          <p className="text-nh-text">{a.detalle}</p>
        </Alerta>
      ))}
    </section>
  );
}