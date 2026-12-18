import type { Metadata } from 'next';
import { RequiereSesion } from '@/components/sesion/RequiereSesion';
import { HojaRecepcion } from './HojaRecepcion';

export const metadata: Metadata = { title: 'Acta de recepción' };

/** Fuera del shell de la aplicación: la página es solo el papel que se firma. */
export default async function PaginaImprimirRecepcion({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequiereSesion>
      <HojaRecepcion id={id} />
    </RequiereSesion>
  );
}