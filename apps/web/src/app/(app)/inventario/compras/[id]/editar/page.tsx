import type { Metadata } from 'next';
import { EditarOrdenCompra } from '@/components/compras/EditarOrdenCompra';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';

export const metadata: Metadata = { title: 'Editar orden de compra' };

export default async function PaginaEditarOrden({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <ProtegerModulo slug="inventario" permiso="compras:editar">
      <EditarOrdenCompra id={id} />
    </ProtegerModulo>
  );
}