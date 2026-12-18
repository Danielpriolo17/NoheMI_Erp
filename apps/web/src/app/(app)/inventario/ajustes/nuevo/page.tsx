import type { Metadata } from 'next';
import { FormAjuste } from '@/components/inventario/FormAjuste';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';

export const metadata: Metadata = { title: 'Proponer ajuste' };

export default function PaginaNuevoAjuste() {
  return (
    <ProtegerModulo slug="inventario" permiso="ajustes:crear">
      <FormAjuste />
    </ProtegerModulo>
  );
}