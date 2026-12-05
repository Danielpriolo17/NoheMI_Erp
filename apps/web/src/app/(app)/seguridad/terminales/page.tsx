import type { Metadata } from 'next';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { PanelTerminales } from './PanelTerminales';

export const metadata: Metadata = { title: 'Terminales y cajas' };

export default function PaginaTerminales() {
  return (
    <ProtegerModulo slug="seguridad" permiso="seguridad:leer">
      <PanelTerminales />
    </ProtegerModulo>
  );
}