import type { Metadata } from 'next';
import { FormMerma } from '@/components/inventario/FormMerma';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';

export const metadata: Metadata = { title: 'Registrar merma' };

export default function PaginaNuevaMerma() {
  return (
    <ProtegerModulo slug="inventario" permiso="ajustes:crear">
      <FormMerma />
    </ProtegerModulo>
  );
}