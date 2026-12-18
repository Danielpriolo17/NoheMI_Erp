import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { PanelReposicion } from './PanelReposicion';

export const metadata: Metadata = { title: 'Sugerencias de compra' };

export default function PaginaReposicion() {
  return (
    <ProtegerModulo slug="inventario" permiso="compras:leer">
      <Suspense>
        <PanelReposicion />
      </Suspense>
    </ProtegerModulo>
  );
}