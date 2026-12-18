import type { Metadata } from 'next';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { PanelFiscal } from './PanelFiscal';

export const metadata: Metadata = { title: 'Consecutivos fiscales' };

export default function PaginaFiscal() {
  return (
    <ProtegerModulo slug="seguridad" permiso="fiscal:leer">
      <PanelFiscal />
    </ProtegerModulo>
  );
}