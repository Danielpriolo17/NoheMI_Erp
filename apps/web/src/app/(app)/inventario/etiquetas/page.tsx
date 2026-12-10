import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { PanelEtiquetas } from './PanelEtiquetas';

export const metadata: Metadata = { title: 'Etiquetas de código de barras' };

export default function PaginaEtiquetas() {
  return (
    <ProtegerModulo slug="inventario" permiso="catalogo:leer">
      {/* useSearchParams: ?producto=<id> precarga desde la ficha */}
      <Suspense>
        <PanelEtiquetas />
      </Suspense>
    </ProtegerModulo>
  );
}