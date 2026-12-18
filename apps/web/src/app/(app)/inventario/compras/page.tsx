import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { PanelOrdenes } from './PanelOrdenes';

export const metadata: Metadata = { title: 'Órdenes de compra' };

export default function PaginaOrdenes() {
  return (
    <ProtegerModulo slug="inventario" permiso="compras:leer">
      <Suspense>
        <PanelOrdenes />
      </Suspense>
    </ProtegerModulo>
  );
}