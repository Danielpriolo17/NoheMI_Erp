import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { PanelConteos } from './PanelConteos';

export const metadata: Metadata = { title: 'Conteos cíclicos' };

export default function PaginaConteos() {
  return (
    <ProtegerModulo slug="inventario" permiso="traslados:leer">
      <Suspense>
        <PanelConteos />
      </Suspense>
    </ProtegerModulo>
  );
}