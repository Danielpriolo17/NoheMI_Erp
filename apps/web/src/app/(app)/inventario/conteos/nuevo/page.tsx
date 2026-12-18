import type { Metadata } from 'next';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { FormConteo } from '@/components/inventario/conteos/FormConteo';

export const metadata: Metadata = { title: 'Nuevo conteo' };

export default function PaginaNuevoConteo() {
  return (
    <ProtegerModulo slug="inventario" permiso="traslados:crear">
      <FormConteo />
    </ProtegerModulo>
  );
}