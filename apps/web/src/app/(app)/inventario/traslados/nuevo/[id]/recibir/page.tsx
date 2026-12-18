import type { Metadata } from 'next';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { RecibirTraslado } from '@/components/inventario/traslados/RecibirTraslado';

export const metadata: Metadata = { title: 'Confirmar recepción' };

export default async function PaginaRecibirTraslado({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <ProtegerModulo slug="inventario" permiso="traslados:crear">
      <RecibirTraslado id={id} />
    </ProtegerModulo>
  );
}