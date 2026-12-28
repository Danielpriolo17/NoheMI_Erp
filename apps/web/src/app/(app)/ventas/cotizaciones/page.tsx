import type { Metadata } from 'next';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { PanelCotizaciones } from '@/components/ventas/cotizaciones/PanelCotizaciones';

export const metadata: Metadata = { title: 'Cotizaciones' };

export default function PaginaCotizaciones() {
  return (
    <ProtegerModulo slug="ventas" permiso="cotizaciones:leer">
      <PanelCotizaciones />
    </ProtegerModulo>
  );
}