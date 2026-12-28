import type { Metadata } from 'next';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { NuevaCotizacion } from '@/components/ventas/cotizaciones/PaginasCotizacion';

export const metadata: Metadata = { title: 'Nueva cotización' };

type Props = { searchParams: Promise<{ cliente?: string }> };

export default async function PaginaNuevaCotizacion({ searchParams }: Props) {
  const { cliente } = await searchParams;
  return (
    <ProtegerModulo slug="ventas" permiso="cotizaciones:leer">
      <NuevaCotizacion clienteInicial={cliente} />
    </ProtegerModulo>
  );
}