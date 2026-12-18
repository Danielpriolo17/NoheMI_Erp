import type { Metadata } from 'next';
import { DetalleRecepcion } from '@/components/compras/DetalleRecepcion';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';

export const metadata: Metadata = { title: 'Recepción' };

export default async function PaginaRecepcion({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <ProtegerModulo slug="inventario" permiso="recepcion:leer">
      <DetalleRecepcion id={id} />
    </ProtegerModulo>
  );
}