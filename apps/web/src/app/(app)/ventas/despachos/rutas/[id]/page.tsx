import type { Metadata } from 'next';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { DetalleRuta } from '@/components/ventas/despachos/DetalleRuta';

export const metadata: Metadata = { title: 'Ruta de reparto' };

export default async function PaginaRuta({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <ProtegerModulo slug="ventas" permiso="despachos:leer">
      <DetalleRuta id={id} />
    </ProtegerModulo>
  );
}