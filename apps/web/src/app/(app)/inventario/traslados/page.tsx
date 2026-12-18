import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { PanelTraslados } from './PanelTraslados';

export const metadata: Metadata = { title: 'Traslados' };

export default function PaginaTraslados() {
  return (
    <ProtegerModulo slug="inventario" permiso="traslados:leer">
      <Suspense>
        <PanelTraslados />
      </Suspense>
    </ProtegerModulo>
  );
}