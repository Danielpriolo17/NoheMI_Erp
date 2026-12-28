import type { Metadata } from 'next';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { DetalleCotizacion } from '@/components/ventas/cotizaciones/DetalleCotizacion';

export const metadata: Metadata = { title: 'Cotización' };

export default async function PaginaCotizacion({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <ProtegerModulo slug="ventas" permiso="cotizaciones:leer">
      <DetalleCotizacion id={id} />
    </ProtegerModulo>
  );
}