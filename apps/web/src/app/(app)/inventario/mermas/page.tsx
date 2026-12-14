import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { PanelMermas } from './PanelMermas';

export const metadata: Metadata = { title: 'Control de mermas' };

export default function PaginaMermas() {
  return (
    <ProtegerModulo slug="inventario" permiso="ajustes:leer">
      <Suspense>
        <PanelMermas />
      </Suspense>
    </ProtegerModulo>
  );
}