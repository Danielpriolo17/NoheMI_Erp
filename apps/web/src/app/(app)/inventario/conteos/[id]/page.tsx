import type { Metadata } from 'next';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { DetalleConteo } from '@/components/inventario/conteos/DetalleConteo';

export const metadata: Metadata = { title: 'Conteo cíclico' };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ creado?: string; ronda?: string }> };

export default async function PaginaConteo({ params, searchParams }: Props) {
  const [{ id }, { creado, ronda }] = await Promise.all([params, searchParams]);
  return (
    <ProtegerModulo slug="inventario" permiso="traslados:leer">
      <DetalleConteo id={id} creado={creado === '1'} ronda={ronda} />
    </ProtegerModulo>
  );
}