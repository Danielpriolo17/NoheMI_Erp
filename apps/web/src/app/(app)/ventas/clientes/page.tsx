import type { Metadata } from 'next';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { PanelClientes } from '@/components/ventas/clientes/PanelClientes';

export const metadata: Metadata = { title: 'Clientes' };

export default function PaginaClientes() {
  return (
    <ProtegerModulo slug="ventas" permiso="cotizaciones:leer">
      <PanelClientes />
    </ProtegerModulo>
  );
}