import type { Metadata } from 'next';
import { DetalleOrdenCompra } from '@/components/compras/DetalleOrdenCompra';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';

export const metadata: Metadata = { title: 'Orden de compra' };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ creada?: string; editada?: string }> };

export default async function PaginaOrden({ params, searchParams }: Props) {
  const [{ id }, { creada, editada }] = await Promise.all([params, searchParams]);
  return (
    <ProtegerModulo slug="inventario" permiso="compras:leer">
      <DetalleOrdenCompra id={id} aviso={creada === '1' ? 'creada' : editada === '1' ? 'editada' : null} />
    </ProtegerModulo>
  );
}