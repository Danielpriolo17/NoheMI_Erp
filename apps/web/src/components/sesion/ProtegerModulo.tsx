'use client';

import type { ReactNode } from 'react';
import { Lock } from 'lucide-react';
import { Card } from '@nohemi/ui';
import { buscarModulo } from '@/config/navegacion';
import { useModulosPermitidos } from '@/lib/sesion/modulos';

/** Muestra el contenido solo si el rol del usuario tiene acceso al módulo (la API también lo exige). */
export function ProtegerModulo({ slug, children }: { slug: string; children: ReactNode }) {
  const permitidos = useModulosPermitidos();
  if (permitidos.some((m) => m.slug === slug)) return <>{children}</>;
  return (
    <div className="mx-auto max-w-xl pt-10">
      <Card
        icono={<Lock size={20} strokeWidth={1.75} />}
        titulo="Acceso restringido"
        descripcion={`Su rol no tiene permisos sobre el módulo ${buscarModulo(slug)?.titulo ?? ''}. Si lo necesita, solicítelo a un administrador.`}
      />
    </div>
  );
}