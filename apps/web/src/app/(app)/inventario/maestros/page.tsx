import type { Metadata } from 'next';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { PanelMaestros } from './PanelMaestros';

export const metadata: Metadata = { title: 'Categorías, marcas y unidades' };

export default function PaginaMaestros() {
  return (
    <ProtegerModulo slug="inventario" permiso="catalogo:leer">
      <PanelMaestros />
    </ProtegerModulo>
  );
}