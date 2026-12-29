import type { Metadata } from 'next';
import { PanelCaja } from '@/components/caja/PanelCaja';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';

export const metadata: Metadata = { title: 'Caja y Tesorería' };

export default function PaginaCaja() {
  return (
    <ProtegerModulo slug="caja" permiso="caja:leer">
      <PanelCaja />
    </ProtegerModulo>
  );
}