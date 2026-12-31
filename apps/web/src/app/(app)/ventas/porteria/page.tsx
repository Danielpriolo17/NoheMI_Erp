import type { Metadata } from 'next';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { PanelPorteria } from '@/components/ventas/entregas/PanelPorteria';

export const metadata: Metadata = { title: 'Portería' };

export default function PaginaPorteria() {
  return (
    <ProtegerModulo slug="ventas" permiso="porteria:validar_salida">
      <PanelPorteria />
    </ProtegerModulo>
  );
}