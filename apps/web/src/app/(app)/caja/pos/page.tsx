import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PantallaPos } from '@/components/caja/pos/PantallaPos';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';

export const metadata: Metadata = { title: 'Punto de venta' };

export default function PaginaPos() {
  return (
    <ProtegerModulo slug="caja" permiso="facturacion:crear">
      <Suspense>
        <PantallaPos />
      </Suspense>
    </ProtegerModulo>
  );
}