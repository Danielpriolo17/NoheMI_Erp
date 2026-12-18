import type { Metadata } from 'next';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { PanelInvestigaciones } from './PanelInvestigaciones';

export const metadata: Metadata = { title: 'Faltantes en investigación' };

export default function PaginaInvestigaciones() {
  return (
    <ProtegerModulo slug="inventario" permiso="traslados:leer">
      <PanelInvestigaciones />
    </ProtegerModulo>
  );
}