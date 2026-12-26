import type { Metadata } from 'next';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { AltaCliente } from '@/components/ventas/clientes/AltaCliente';

export const metadata: Metadata = { title: 'Nuevo cliente' };

export default function PaginaNuevoCliente() {
  return (
    <ProtegerModulo slug="ventas" permiso="cotizaciones:leer">
      <AltaCliente />
    </ProtegerModulo>
  );
}