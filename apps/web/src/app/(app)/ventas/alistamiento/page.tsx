import type { Metadata } from 'next';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { PanelAlistamiento } from '@/components/ventas/entregas/PanelAlistamiento';

export const metadata: Metadata = { title: 'Alistamiento' };

export default function PaginaAlistamiento() {
  return (
    <ProtegerModulo slug="ventas" permiso="despachos:leer">
      <PanelAlistamiento />
    </ProtegerModulo>
  );
}