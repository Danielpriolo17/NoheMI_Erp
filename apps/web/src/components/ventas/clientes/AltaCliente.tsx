'use client';

import { Lock } from 'lucide-react';
import { Card } from '@nohemi/ui';
import { Migas } from '@/components/comun/Migas';
import { useSesion } from '@/lib/sesion/SesionProvider';
import { FormCliente } from './FormCliente';

/** RF-12 · Alta de clientes: la hacen quien cotiza, quien factura y cartera. */
export function AltaCliente() {
  const { tienePermiso } = useSesion();
  if (!(tienePermiso('cotizaciones:crear') || tienePermiso('facturacion:crear') || tienePermiso('finanzas:editar'))) {
    return (
      <div className="mx-auto max-w-xl pt-10">
        <Card icono={<Lock size={20} strokeWidth={1.75} />} titulo="Acceso restringido" descripcion="Su rol no crea clientes. Si lo necesita, solicítelo a un administrador." />
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Ventas y POS', href: '/ventas' }, { titulo: 'Clientes', href: '/ventas/clientes' }, { titulo: 'Nuevo' }]} />
      <header>
        <h1 className="text-xl font-semibold text-nh-strong">Nuevo cliente</h1>
        <p className="mt-0.5 text-[13px] text-nh-muted">El NIT se verifica con su dígito de verificación. Si el tercero ya existe como proveedor, se reutilizan sus datos.</p>
      </header>
      <FormCliente />
    </div>
  );
}