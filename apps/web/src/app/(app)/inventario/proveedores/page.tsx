import type { Metadata } from 'next';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { PanelProveedores } from './PanelProveedores';

export const metadata: Metadata = { title: 'Proveedores' };

export default function PaginaProveedores() {
  return (
    <ProtegerModulo slug="inventario" permiso="compras:leer">
      <PanelProveedores />
    </ProtegerModulo>
  );
}