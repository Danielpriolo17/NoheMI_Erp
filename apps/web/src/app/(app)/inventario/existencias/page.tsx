import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { PanelExistencias } from './PanelExistencias';

export const metadata: Metadata = { title: 'Existencias' };

export default function PaginaExistencias() {
  return (
    <ProtegerModulo slug="inventario" permiso="catalogo:leer">
      <Suspense>
        <PanelExistencias />
      </Suspense>
    </ProtegerModulo>
  );
}