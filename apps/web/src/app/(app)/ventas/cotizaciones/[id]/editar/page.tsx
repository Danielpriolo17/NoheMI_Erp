import type { Metadata } from 'next';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { EditarCotizacion } from '@/components/ventas/cotizaciones/PaginasCotizacion';

export const metadata: Metadata = { title: 'Editar cotización' };

export default async function PaginaEditarCotizacion({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <ProtegerModulo slug="ventas" permiso="cotizaciones:editar">
      <EditarCotizacion id={id} />
    </ProtegerModulo>
  );
}