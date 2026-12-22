import type { Metadata } from 'next';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { EditorPrecios } from '@/components/ventas/EditorPrecios';

export const metadata: Metadata = { title: 'Lista de precios' };

export default async function PaginaLista({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <ProtegerModulo slug="ventas" permiso="costos:leer">
      <EditorPrecios id={id} />
    </ProtegerModulo>
  );
}