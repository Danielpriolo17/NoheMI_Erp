import type { Metadata } from 'next';
import { Suspense } from 'react';
import { RequiereSesion } from '@/components/sesion/RequiereSesion';
import { HojaEtiquetas } from './HojaEtiquetas';

export const metadata: Metadata = { title: 'Imprimir etiquetas' };

/** Fuera del shell de la aplicación: la página es solo el papel a imprimir. */
export default function PaginaImprimirEtiquetas() {
  return (
    <RequiereSesion>
      <Suspense>
        <HojaEtiquetas />
      </Suspense>
    </RequiereSesion>
  );
}