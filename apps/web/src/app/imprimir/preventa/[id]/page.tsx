import type { Metadata } from 'next';
import { RequiereSesion } from '@/components/sesion/RequiereSesion';
import { TicketPreventa } from './TicketPreventa';

export const metadata: Metadata = { title: 'Ticket de preventa' };

/** Fuera del shell: la página es solo la tirilla de 80 mm que el cliente lleva a la caja. */
export default async function PaginaImprimirPreventa({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequiereSesion>
      <TicketPreventa id={id} />
    </RequiereSesion>
  );
}