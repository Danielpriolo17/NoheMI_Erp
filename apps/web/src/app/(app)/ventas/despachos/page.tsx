import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { PanelDespachos } from '@/components/ventas/despachos/PanelDespachos';

export const metadata: Metadata = { title: 'Despachos y rutas' };

export default function PaginaDespachos() {
  return (
    <ProtegerModulo slug="ventas" permiso="despachos:crear">
      <Suspense>
        <PanelDespachos />
      </Suspense>
    </ProtegerModulo>
  );
}