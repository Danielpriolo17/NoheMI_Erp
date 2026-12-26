'use client';

import { useState } from 'react';
import { AlertTriangle, Lock, LockOpen } from 'lucide-react';
import { MotivoBloqueo } from '@nohemi/contracts';
import { Alerta, AreaTexto, Boton, Dialogo } from '@nohemi/ui';
import { api } from '@/lib/api';
import { erroresDeApi, erroresPorCampo } from '@/lib/formularios';

/**
 * RF-12 / RF-23 · Suspender o restablecer el crédito del cliente. El motivo es obligatorio y
 * queda en la bitácora inmutable con el usuario que tomó la decisión.
 */
export function DialogoBloqueo({ clienteId, razonSocial, accion, onCerrar, onHecho }: { clienteId: string; razonSocial: string; accion: 'bloquear' | 'desbloquear'; onCerrar: () => void; onHecho: () => void }) {
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [general, setGeneral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const bloquear = accion === 'bloquear';

  const confirmar = async () => {
    if (enviando) return;
    const d = MotivoBloqueo.safeParse({ motivo });
    if (!d.success) {
      setError(erroresPorCampo(d.error.issues).motivo ?? 'Revise el motivo');
      return;
    }
    setError(null);
    setGeneral(null);
    setEnviando(true);
    try {
      await api(`/ventas/clientes/${clienteId}/${bloquear ? 'bloqueo' : 'desbloqueo'}`, { metodo: 'POST', cuerpo: d.data });
      onHecho();
    } catch (e) {
      const r = erroresDeApi(e);
      setError(r.campos.motivo ?? null);
      setGeneral(r.general);
      setEnviando(false);
    }
  };

  return (
    <Dialogo
      icono={bloquear ? <Lock size={18} /> : <LockOpen size={18} />}
      titulo={bloquear ? `Suspender el crédito de ${razonSocial}` : `Restablecer el crédito de ${razonSocial}`}
      descripcion={
        bloquear
          ? 'El cliente no podrá comprar a crédito hasta que cartera levante la suspensión. Las ventas de contado siguen permitidas.'
          : 'El cliente volverá a comprar a crédito si tiene cupo disponible y no está en mora.'
      }
      onCerrar={onCerrar}
      bloqueado={enviando}
      pie={
        <>
          <Boton variante="secundario" onClick={onCerrar} disabled={enviando}>
            Cancelar
          </Boton>
          <Boton variante={bloquear ? 'peligro' : 'primario'} onClick={() => void confirmar()} cargando={enviando}>
            {bloquear ? 'Suspender crédito' : 'Restablecer crédito'}
          </Boton>
        </>
      }
    >
      <div className="space-y-3">
        {general && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{general}</Alerta>}
        <AreaTexto
          etiqueta="Motivo"
          data-autofocus
          rows={3}
          value={motivo}
          error={error ?? undefined}
          ayuda={bloquear ? 'Ej.: cheque devuelto, acuerdo de pago incumplido, cambio de razón social.' : 'Ej.: pagó la factura vencida, nuevo acuerdo de pago firmado.'}
          onChange={(e) => setMotivo(e.target.value)}
        />
      </div>
    </Dialogo>
  );
}