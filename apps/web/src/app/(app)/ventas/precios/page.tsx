import type { Metadata } from 'next';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { ConsultaPrecios } from '@/components/ventas/ConsultaPrecios';

export const metadata: Metadata = { title: 'Consulta de precios' };

export default function PaginaConsultaPrecios() {
  return (
    <ProtegerModulo slug="ventas">
      <ConsultaPrecios />
    </ProtegerModulo>
  );
}