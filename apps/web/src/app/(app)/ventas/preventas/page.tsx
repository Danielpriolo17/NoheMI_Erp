import type { Metadata } from 'next';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { PanelPreventas } from '@/components/ventas/preventas/PanelPreventas';

export const metadata: Metadata = { title: 'Preventas' };

export default function PaginaPreventas() {
  return (
    <ProtegerModulo slug="ventas">
      <PanelPreventas />
    </ProtegerModulo>
  );
}