import type { Metadata } from 'next';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { ContenedorFicha } from './ContenedorFicha';

export const metadata: Metadata = { title: 'Ficha de producto' };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ creado?: string }> };

export default async function PaginaFichaProducto({ params, searchParams }: Props) {
  const [{ id }, { creado }] = await Promise.all([params, searchParams]);
  return (
    <ProtegerModulo slug="inventario" permiso="catalogo:leer">
      <ContenedorFicha id={id} recienCreado={creado === '1'} />
    </ProtegerModulo>
  );
}