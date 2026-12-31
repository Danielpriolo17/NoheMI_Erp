import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { PanelCustodia } from '@/components/ventas/entregas/PanelCustodia';

export const metadata: Metadata = { title: 'Custodia' };

export default function PaginaCustodia() {
  return (
    <ProtegerModulo slug="ventas" permiso="despachos:leer">
      <Suspense>
        <PanelCustodia />
      </Suspense>
    </ProtegerModulo>
  );
}