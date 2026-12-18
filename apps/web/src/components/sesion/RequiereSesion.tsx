'use client';

import { type ReactNode, useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useInactividad } from '@/hooks/UseInactividad';
import { useSesion } from '@/lib/sesion/SesionProvider';
import { AvisoInactividad } from './AvisoInactividad';
import { PantallaCarga } from './PantallaCarga';

/** Protege las rutas de la aplicación: exige sesión válida y clave definitiva. */
export function RequiereSesion({ children }: { children: ReactNode }) {
  const { sesion } = useSesion();
  const router = useRouter();
  const ruta = usePathname();

  useEffect(() => {
    if (sesion.estado === 'anonimo') {
      const params = new URLSearchParams({ siguiente: ruta });
      if (sesion.motivo && sesion.motivo !== 'salida') params.set('motivo', sesion.motivo);
      router.replace(`/login?${params.toString()}`);
    } else if (sesion.estado === 'autenticado' && sesion.sesion.usuario.debeCambiarClave) {
      router.replace('/cambiar-clave');
    }
  }, [sesion, ruta, router]);

  if (sesion.estado !== 'autenticado' || sesion.sesion.usuario.debeCambiarClave) {
    return <PantallaCarga mensaje={sesion.estado === 'cargando' ? 'Verificando sesión…' : 'Redirigiendo…'} />;
  }
  return <SesionActiva inactividadSegundos={sesion.sesion.inactividadSegundos}>{children}</SesionActiva>;
}

function SesionActiva({ inactividadSegundos, children }: { inactividadSegundos: number; children: ReactNode }) {
  const { cerrar, refrescar } = useSesion();
  const restante = useInactividad({
    segundos: inactividadSegundos,
    onExpira: () => void cerrar('inactividad'),
    onLatido: () => void refrescar().catch(() => undefined),
  });
  return (
    <>
      {children}
      <AvisoInactividad restante={restante} />
    </>
  );
}