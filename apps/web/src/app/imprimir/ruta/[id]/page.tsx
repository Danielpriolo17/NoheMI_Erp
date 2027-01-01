import type { Metadata } from 'next';
import { RequiereSesion } from '@/components/sesion/RequiereSesion';
import { PlanillaRuta } from './PlanillaRuta';

export const metadata: Metadata = { title: 'Planilla de ruta' };

/** Fuera del shell: planilla de reparto y manifiesto de carga en tamaño carta. */
export default async function PaginaImprimirRuta({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequiereSesion>
      <PlanillaRuta id={id} />
    </RequiereSesion>
  );
}