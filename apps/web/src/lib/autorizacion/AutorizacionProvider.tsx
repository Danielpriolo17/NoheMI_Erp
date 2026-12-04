'use client';

import { type ReactNode, createContext, useCallback, useContext, useRef, useState } from 'react';
import type { AprobacionEmitida } from '@nohemi/contracts';
import { ModalAutorizacion, type PeticionAutorizacion } from '@/components/autorizacion/ModalAutorizacion';

type Solicitar = (p: PeticionAutorizacion) => Promise<AprobacionEmitida | null>;

const Contexto = createContext<Solicitar | null>(null);

/**
 * Expone `solicitar()`: abre el modal de supervisor y resuelve con la aprobación emitida
 * (o null si se cancela). Uso en cualquier pantalla:
 *   const aprobacion = await solicitarAutorizacion({ accion: 'factura:anular', recursoId, contexto });
 *   if (aprobacion) await api('/facturas/…/anular', { cuerpo: { aprobacionId: aprobacion.id, … } });
 */
export function AutorizacionProvider({ children }: { children: ReactNode }) {
  const [peticion, setPeticion] = useState<PeticionAutorizacion | null>(null);
  const resolver = useRef<((a: AprobacionEmitida | null) => void) | null>(null);

  const terminar = useCallback((a: AprobacionEmitida | null) => {
    resolver.current?.(a);
    resolver.current = null;
    setPeticion(null);
  }, []);

  const solicitar = useCallback<Solicitar>(
    (p) =>
      new Promise((resolve) => {
        resolver.current?.(null); // una sola solicitud a la vez
        resolver.current = resolve;
        setPeticion(p);
      }),
    [],
  );

  return (
    <Contexto.Provider value={solicitar}>
      {children}
      {peticion && <ModalAutorizacion peticion={peticion} onAprobada={terminar} onCancelar={() => terminar(null)} />}
    </Contexto.Provider>
  );
}

export function useAutorizacionSupervisor(): Solicitar {
  const c = useContext(Contexto);
  if (!c) throw new Error('useAutorizacionSupervisor debe usarse dentro de <AutorizacionProvider>');
  return c;
}