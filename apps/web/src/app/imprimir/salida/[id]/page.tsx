import type { Metadata } from 'next';
import { RequiereSesion } from '@/components/sesion/RequiereSesion';
import { TirillaSalida } from './TirillaSalida';

export const metadata: Metadata = { title: 'Comprobante de salida' };

/** Fuera del shell: tirilla de 80 mm con el QR que el cliente presenta en portería. */
export default async function PaginaImprimirSalida({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequiereSesion>
      <TirillaSalida id={id} />
    </RequiereSesion>
  );
}