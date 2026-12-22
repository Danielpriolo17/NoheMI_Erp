import type { Metadata } from 'next';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { PanelListas } from '@/components/ventas/PanelListas';

export const metadata: Metadata = { title: 'Listas de precios' };

export default function PaginaListas() {
  return (
    <ProtegerModulo slug="ventas" permiso="costos:leer">
      <PanelListas />
    </ProtegerModulo>
  );
}