import type { Metadata } from 'next';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { InformeExactitud } from './InformeExactitud';

export const metadata: Metadata = { title: 'Exactitud del inventario' };

export default function PaginaInformeIra() {
  return (
    <ProtegerModulo slug="inventario" permiso="traslados:leer">
      <InformeExactitud />
    </ProtegerModulo>
  );
}