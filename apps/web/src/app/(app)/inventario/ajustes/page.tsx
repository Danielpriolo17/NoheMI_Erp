import type { Metadata } from 'next';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { PanelAjustes } from './PanelAjustes';

export const metadata: Metadata = { title: 'Ajustes de inventario' };

export default function PaginaAjustes() {
  return (
    <ProtegerModulo slug="inventario">
      <PanelAjustes />
    </ProtegerModulo>
  );
}