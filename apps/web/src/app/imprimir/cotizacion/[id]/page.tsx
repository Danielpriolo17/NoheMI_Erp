import type { Metadata } from 'next';
import { RequiereSesion } from '@/components/sesion/RequiereSesion';
import { HojaCotizacion } from './HojaCotizacion';

export const metadata: Metadata = { title: 'Cotización' };

/** Fuera del shell de la aplicación: la página es solo el papel (o el PDF) que recibe el cliente. */
export default async function PaginaImprimirCotizacion({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequiereSesion>
      <HojaCotizacion id={id} />
    </RequiereSesion>
  );
}