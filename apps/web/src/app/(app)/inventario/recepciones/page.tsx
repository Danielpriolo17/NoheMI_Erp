import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { PanelRecepciones } from './PanelRecepciones';

export const metadata: Metadata = { title: 'Recepciones' };

export default function PaginaRecepciones() {
  return (
    <ProtegerModulo slug="inventario" permiso="recepcion:leer">
      <Suspense>
        <PanelRecepciones />
      </Suspense>
    </ProtegerModulo>
  );
}