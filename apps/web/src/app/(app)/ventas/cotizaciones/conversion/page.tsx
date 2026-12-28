import type { Metadata } from 'next';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { ReporteConversion } from '@/components/ventas/cotizaciones/ReporteConversion';

export const metadata: Metadata = { title: 'Tasa de conversión' };

export default function PaginaReporteConversion() {
  return (
    <ProtegerModulo slug="ventas" permiso="cotizaciones:leer">
      <ReporteConversion />
    </ProtegerModulo>
  );
}