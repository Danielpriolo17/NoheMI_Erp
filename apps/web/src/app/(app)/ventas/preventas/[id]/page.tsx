import type { Metadata } from 'next';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { DetallePreventa } from '@/components/ventas/preventas/DetallePreventa';

export const metadata: Metadata = { title: 'Preventa' };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ nueva?: string }> };

export default async function PaginaPreventa({ params, searchParams }: Props) {
  const [{ id }, { nueva }] = await Promise.all([params, searchParams]);
  return (
    <ProtegerModulo slug="ventas">
      <DetallePreventa id={id} nueva={nueva === '1'} />
    </ProtegerModulo>
  );
}