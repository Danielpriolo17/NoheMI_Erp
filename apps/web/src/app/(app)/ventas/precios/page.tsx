import type { Metadata } from 'next';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { ConsultaPrecios } from '@/components/ventas/ConsultaPrecios';

export const metadata: Metadata = { title: 'Consulta de precios' };

type Props = { searchParams: Promise<{ cliente?: string }> };

export default async function PaginaConsultaPrecios({ searchParams }: Props) {
  const { cliente } = await searchParams;
  return (
    <ProtegerModulo slug="ventas">
      <ConsultaPrecios clienteInicial={cliente} />
    </ProtegerModulo>
  );
}