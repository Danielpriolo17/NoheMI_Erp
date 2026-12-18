import type { Metadata } from 'next';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { DetalleTraslado } from '@/components/inventario/traslados/DetalleTraslado';

export const metadata: Metadata = { title: 'Traslado' };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ creado?: string }> };

export default async function PaginaTraslado({ params, searchParams }: Props) {
  const [{ id }, { creado }] = await Promise.all([params, searchParams]);
  return (
    <ProtegerModulo slug="inventario" permiso="traslados:leer">
      <DetalleTraslado id={id} recienCreado={creado === '1'} />
    </ProtegerModulo>
  );
}