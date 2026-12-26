'use client';

import { AlertTriangle, CreditCard, Info } from 'lucide-react';
import type { EstadoCredito, EstadoCreditoCodigo } from '@nohemi/contracts';
import { Alerta, Badge, Card, cn } from '@nohemi/ui';
import { ESTADOS_CREDITO, usoCupo } from '@/lib/clientes';
import { formatoPesos } from '@/lib/formato';

export function InsigniaCredito({ estado, className }: { estado: EstadoCreditoCodigo; className?: string }) {
  const e = ESTADOS_CREDITO[estado];
  return (
    <span title={e.ayuda} className={className}>
      <Badge tono={e.tono}>{e.etiqueta}</Badge>
    </span>
  );
}

/** Barra del cupo usado: verde, ámbar desde el 80 % y roja si está agotado o bloqueado. */
export function BarraCupo({ credito, className }: { credito: EstadoCredito; className?: string }) {
  const uso = usoCupo(credito.cupo, credito.utilizado);
  const bloqueado = credito.estado === 'BLOQUEADO_MORA' || credito.estado === 'BLOQUEADO_MANUAL' || credito.estado === 'AGOTADO';
  return (
    <div
      role="meter"
      aria-label="Cupo de crédito usado"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(uso)}
      aria-valuetext={`${Math.round(uso)} % del cupo usado`}
      className={cn('h-2 w-full overflow-hidden rounded-full bg-nh-border', className)}
    >
      <div
        className={cn('h-full rounded-full transition-[width]', bloqueado ? 'bg-nh-danger' : uso >= 80 ? 'bg-nh-warning' : 'bg-nh-success')}
        style={{ width: `${uso}%` }}
      />
    </div>
  );
}

/** RF-12 · Estado del cupo en pantalla, con la alerta bloqueante por cartera morosa. */
export function TarjetaCredito({ credito, decidido = null, className }: { credito: EstadoCredito; decidido?: string | null; className?: string }) {
  const conCupo = Number(credito.cupo) > 0;
  return (
    <Card
      icono={<CreditCard size={20} strokeWidth={1.75} />}
      titulo="Cupo de crédito"
      descripcion={conCupo ? `Plazo ${credito.plazoDias} días · gracia ${credito.diasGracia} días` : 'Cliente de contado'}
      extra={<InsigniaCredito estado={credito.estado} />}
      className={className}
    >
      <div className="space-y-3">
        {conCupo && (
          <>
            <dl className="grid grid-cols-3 gap-3 tabular-nums">
              <div>
                <dt className="text-[11px] uppercase tracking-wider text-nh-muted">Cupo</dt>
                <dd className="mt-0.5 font-mono text-[15px] font-semibold text-nh-strong">{formatoPesos(credito.cupo)}</dd>
              </div>
              <div>
                <dt className="text-[11px] uppercase tracking-wider text-nh-muted">En cartera</dt>
                <dd className="mt-0.5 font-mono text-[15px] font-semibold text-nh-strong">{formatoPesos(credito.utilizado)}</dd>
              </div>
              <div>
                <dt className="text-[11px] uppercase tracking-wider text-nh-muted">Disponible</dt>
                <dd className={cn('mt-0.5 font-mono text-[15px] font-semibold', credito.puedeVenderCredito ? 'text-nh-success' : 'text-nh-danger')}>
                  {formatoPesos(credito.disponible)}
                </dd>
              </div>
            </dl>
            <BarraCupo credito={credito} />
          </>
        )}
        {credito.vencido.facturas > 0 && (
          <p className="text-[12px] text-nh-text">
            Vencido: <span className="font-mono font-semibold text-nh-danger">{formatoPesos(credito.vencido.saldo)}</span> en {credito.vencido.facturas}{' '}
            {credito.vencido.facturas === 1 ? 'factura' : 'facturas'} · mora máxima {credito.vencido.diasMoraMax} días
          </p>
        )}
        {credito.motivo && credito.estado !== 'CONTADO' && (
          <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>
            {credito.motivo}
            {decidido && <span className="mt-0.5 block text-[11px] opacity-80">{decidido}</span>}
          </Alerta>
        )}
        {credito.alerta && (
          <Alerta tono="alerta" icono={<Info size={15} />}>
            {credito.alerta}
          </Alerta>
        )}
      </div>
    </Card>
  );
}