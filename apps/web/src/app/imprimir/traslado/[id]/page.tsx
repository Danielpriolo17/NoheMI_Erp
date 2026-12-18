import type { Metadata } from 'next';
import { RequiereSesion } from '@/components/sesion/RequiereSesion';
import { GuiaTraslado } from './GuiaTraslado';

export const metadata: Metadata = { title: 'Guía de traslado' };

/** Fuera del shell de la aplicación: la página es solo el papel que acompaña la mercancía. */
export default async function PaginaImprimirTraslado({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequiereSesion>
      <GuiaTraslado id={id} />
    </RequiereSesion>
  );
}