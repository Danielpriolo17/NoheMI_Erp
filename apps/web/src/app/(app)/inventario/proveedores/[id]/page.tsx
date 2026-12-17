import type { Metadata } from 'next';
import { FichaProveedor } from '@/components/compras/FichaProveedor';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';

export const metadata: Metadata = { title: 'Proveedor' };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ creado?: string }> };

export default async function PaginaProveedor({ params, searchParams }: Props) {
  const [{ id }, { creado }] = await Promise.all([params, searchParams]);
  return (
    <ProtegerModulo slug="inventario" permiso="compras:leer">
      <FichaProveedor id={id} recienCreado={creado === '1'} />
    </ProtegerModulo>
  );
}