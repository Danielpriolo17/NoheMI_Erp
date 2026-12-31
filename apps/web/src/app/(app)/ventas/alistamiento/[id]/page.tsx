import type { Metadata } from 'next';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { DetalleAlistamiento } from '@/components/ventas/entregas/DetalleAlistamiento';

export const metadata: Metadata = { title: 'Orden de alistamiento' };

export default async function PaginaOrdenAlistamiento({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <ProtegerModulo slug="ventas" permiso="despachos:leer">
      <DetalleAlistamiento id={id} />
    </ProtegerModulo>
  );
}