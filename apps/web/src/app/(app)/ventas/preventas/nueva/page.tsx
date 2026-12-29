import type { Metadata } from 'next';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { NuevaPreventa } from '@/components/ventas/preventas/NuevaPreventa';

export const metadata: Metadata = { title: 'Nueva preventa' };

export default function PaginaNuevaPreventa() {
  return (
    <ProtegerModulo slug="ventas" permiso="cotizaciones:crear">
      <NuevaPreventa />
    </ProtegerModulo>
  );
}