import type { Metadata } from 'next';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { FichaCliente } from '@/components/ventas/clientes/FichaCliente';

export const metadata: Metadata = { title: 'Cliente' };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ creado?: string }> };

export default async function PaginaCliente({ params, searchParams }: Props) {
  const [{ id }, { creado }] = await Promise.all([params, searchParams]);
  return (
    <ProtegerModulo slug="ventas" permiso="cotizaciones:leer">
      <FichaCliente id={id} recienCreado={creado === '1'} />
    </ProtegerModulo>
  );
}