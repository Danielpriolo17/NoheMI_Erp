import type { Metadata } from 'next';
import { RequiereSesion } from '@/components/sesion/RequiereSesion';
import { HojaOrdenCompra } from './HojaOrdenCompra';

export const metadata: Metadata = { title: 'Orden de compra' };

/** Fuera del shell de la aplicación: la página es solo el papel que se envía al proveedor. */
export default async function PaginaImprimirOrden({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequiereSesion>
      <HojaOrdenCompra id={id} />
    </RequiereSesion>
  );
}
