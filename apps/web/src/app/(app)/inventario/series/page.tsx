import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { PanelSeries } from './PanelSeries';

export const metadata: Metadata = { title: 'Números de serie' };

export default function PaginaSeries() {
  return (
    <ProtegerModulo slug="inventario" permiso="catalogo:leer">
      <Suspense>
        <PanelSeries />
      </Suspense>
    </ProtegerModulo>
  );
}