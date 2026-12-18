import type { Metadata } from 'next';
import { RequiereSesion } from '@/components/sesion/RequiereSesion';
import { PlanillaConteo } from './PlanillaConteo';

export const metadata: Metadata = { title: 'Planilla de conteo' };

/** Fuera del shell de la aplicación: la página es solo la planilla que lleva el equipo. */
export default async function PaginaImprimirConteo({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequiereSesion>
      <PlanillaConteo id={id} />
    </RequiereSesion>
  );
}