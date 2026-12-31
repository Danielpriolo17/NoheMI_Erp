import type { Metadata } from 'next';
import { RequiereSesion } from '@/components/sesion/RequiereSesion';
import { TirillaVale } from './TirillaVale';

export const metadata: Metadata = { title: 'Vale de retiro' };

/** Fuera del shell: vale de retiro parcial de 80 mm con la firma de quien retira. */
export default async function PaginaImprimirVale({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequiereSesion>
      <TirillaVale id={id} />
    </RequiereSesion>
  );
}