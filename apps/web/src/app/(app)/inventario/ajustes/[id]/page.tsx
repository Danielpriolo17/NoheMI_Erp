import type { Metadata } from 'next';
import { DetalleAjuste } from '@/components/inventario/DetalleAjuste';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';

export const metadata: Metadata = { title: 'Ajuste de inventario' };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ creado?: string }> };

/** Sin permiso fijo: la API decide (con ajustes:leer se ven todos; con ajustes:crear, los propios). */
export default async function PaginaAjuste({ params, searchParams }: Props) {
  const [{ id }, { creado }] = await Promise.all([params, searchParams]);
  return (
    <ProtegerModulo slug="inventario">
      <DetalleAjuste id={id} recienCreado={creado === '1'} />
    </ProtegerModulo>
  );
}