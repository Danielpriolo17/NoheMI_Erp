import type { Metadata } from 'next';
import { FormOrdenCompra } from '@/components/compras/FormOrdenCompra';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';

export const metadata: Metadata = { title: 'Nueva orden de compra' };

export default function PaginaNuevaOrden() {
  return (
    <ProtegerModulo slug="inventario" permiso="compras:crear">
      <FormOrdenCompra />
    </ProtegerModulo>
  );
}