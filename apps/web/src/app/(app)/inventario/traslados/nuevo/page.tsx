import type { Metadata } from 'next';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { FormTraslado } from '@/components/inventario/traslados/FormTraslado';

export const metadata: Metadata = { title: 'Nuevo traslado' };

export default function PaginaNuevoTraslado() {
  return (
    <ProtegerModulo slug="inventario" permiso="traslados:crear">
      <FormTraslado />
    </ProtegerModulo>
  );
}