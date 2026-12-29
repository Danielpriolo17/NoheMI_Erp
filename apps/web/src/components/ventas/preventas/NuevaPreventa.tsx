'use client';

import { Lock } from 'lucide-react';
import { Card } from '@nohemi/ui';
import { Migas } from '@/components/comun/Migas';
import { useSesion } from '@/lib/sesion/SesionProvider';
import { EditorPreventa } from './EditorPreventa';

/** RF-14a · Pantalla del vendedor de mostrador para armar el pedido y entregar el ticket. */
export function NuevaPreventa() {
  const { tienePermiso } = useSesion();
  if (!tienePermiso('cotizaciones:crear')) {
    return (
      <div className="mx-auto max-w-xl pt-10">
        <Card icono={<Lock size={20} strokeWidth={1.75} />} titulo="Acceso restringido" descripcion="Su rol no genera preventas." />
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Ventas y POS', href: '/ventas' }, { titulo: 'Preventas', href: '/ventas/preventas' }, { titulo: 'Nueva' }]} />
      <header>
        <h1 className="text-xl font-semibold text-nh-strong">Nueva preventa</h1>
        <p className="mt-0.5 text-[13px] text-nh-muted">Arme el pedido y entregue el ticket: el cliente paga en cualquier caja de la sede.</p>
      </header>
      <EditorPreventa />
    </div>
  );
}