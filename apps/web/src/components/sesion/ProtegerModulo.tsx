'use client';

import type { ReactNode } from 'react';
import { Lock } from 'lucide-react';
import { Card } from '@nohemi/ui';
import { buscarModulo } from '@/config/navegacion';
import { useModulosPermitidos } from '@/lib/sesion/modulos';
import { useSesion } from '@/lib/sesion/SesionProvider';

/**
 * Muestra el contenido solo si el rol del usuario tiene acceso al módulo y, si se indica,
 * el permiso concreto de la pantalla (la API también lo exige).
 */
export function ProtegerModulo({ slug, permiso, children }: { slug: string; permiso?: string; children: ReactNode }) {
  const permitidos = useModulosPermitidos();
  const { tienePermiso } = useSesion();
  if (permitidos.some((m) => m.slug === slug) && (!permiso || tienePermiso(permiso))) return <>{children}</>;
  return (
    <div className="mx-auto max-w-xl pt-10">
      <Card
        icono={<Lock size={20} strokeWidth={1.75} />}
        titulo="Acceso restringido"
        descripcion={`Su rol no tiene permisos sobre ${permiso ? 'esta pantalla' : `el módulo ${buscarModulo(slug)?.titulo ?? ''}`}. Si lo necesita, solicítelo a un administrador.`}
      />
    </div>
  );
}