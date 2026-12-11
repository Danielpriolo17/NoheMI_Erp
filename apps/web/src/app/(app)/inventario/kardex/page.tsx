import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { PanelKardex } from './PanelKardex';

export const metadata: Metadata = { title: 'Kardex' };

export default function PaginaKardex() {
  return (
    <ProtegerModulo slug="inventario" permiso="catalogo:leer">
      <Suspense>
        <PanelKardex />
      </Suspense>
    </ProtegerModulo>
  );
}