'use client';

import { type ReactNode, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Alerta, Boton, Dialogo } from '@nohemi/ui';

interface DialogoConfirmacionProps {
  titulo: string;
  children: ReactNode;
  textoConfirmar: string;
  peligroso?: boolean;
  /** Debe lanzar el error para mostrarlo; al resolver, el diálogo se cierra. */
  onConfirmar: () => Promise<void>;
  onCancelar: () => void;
}

/** Confirmación explícita para acciones con efecto (inactivar, reactivar…). Enter confirma, Esc cancela. */
export function DialogoConfirmacion({ titulo, children, textoConfirmar, peligroso = false, onConfirmar, onCancelar }: DialogoConfirmacionProps) {
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirmar = async () => {
    setEnviando(true);
    setError(null);
    try {
      await onConfirmar();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No fue posible completar la acción');
      setEnviando(false);
    }
  };

  return (
    <Dialogo
      titulo={titulo}
      icono={<AlertTriangle size={18} strokeWidth={1.75} />}
      onCerrar={onCancelar}
      bloqueado={enviando}
      pie={
        <>
          <Boton variante="secundario" onClick={onCancelar} disabled={enviando}>
            Cancelar
          </Boton>
          <Boton variante={peligroso ? 'peligro' : 'primario'} cargando={enviando} onClick={() => void confirmar()} data-autofocus>
            {textoConfirmar}
          </Boton>
        </>
      }
    >
      <div className="space-y-3 text-[13px] text-nh-text">
        {children}
        {error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{error}</Alerta>}
      </div>
    </Dialogo>
  );
}