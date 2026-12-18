import type { Metadata } from 'next';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { ContarConteo } from '@/components/inventario/conteos/ContarConteo';

export const metadata: Metadata = { title: 'Contar' };

export default async function PaginaContar({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <ProtegerModulo slug="inventario" permiso="traslados:crear">
      <ContarConteo id={id} />
    </ProtegerModulo>
  );
}