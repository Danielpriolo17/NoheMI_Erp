import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { PanelProductos } from './PanelProductos';

export const metadata: Metadata = { title: 'Catálogo de productos' };

export default function PaginaProductos() {
  return (
    <ProtegerModulo slug="inventario" permiso="catalogo:leer">
      {/* useSearchParams: la búsqueda se conserva en la URL */}
      <Suspense>
        <PanelProductos />
      </Suspense>
    </ProtegerModulo>
  );
}