import type { Metadata } from 'next';
import { RequiereSesion } from '@/components/sesion/RequiereSesion';
import { TirillaFactura } from './TirillaFactura';

export const metadata: Metadata = { title: 'Tirilla' };

/** Fuera del shell: la página es solo la tirilla de 80 mm de la venta. */
export default async function PaginaImprimirFactura({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequiereSesion>
      <TirillaFactura id={id} />
    </RequiereSesion>
  );
}