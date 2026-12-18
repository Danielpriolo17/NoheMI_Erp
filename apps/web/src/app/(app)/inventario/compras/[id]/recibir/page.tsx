import type { Metadata } from 'next';
import { RecibirOrden } from '@/components/compras/RecibirOrden';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';

export const metadata: Metadata = { title: 'Recibir mercancía' };

export default async function PaginaRecibir({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <ProtegerModulo slug="inventario" permiso="recepcion:crear">
      <RecibirOrden id={id} />
    </ProtegerModulo>
  );
}