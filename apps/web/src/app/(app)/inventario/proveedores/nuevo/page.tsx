import type { Metadata } from 'next';
import { FormProveedor } from '@/components/compras/FormProveedor';
import { Migas } from '@/components/comun/Migas';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';

export const metadata: Metadata = { title: 'Nuevo proveedor' };

export default function PaginaNuevoProveedor() {
  return (
    <ProtegerModulo slug="inventario" permiso="compras:crear">
      <div className="mx-auto max-w-6xl space-y-5">
        <Migas
          items={[
            { titulo: 'Inicio', href: '/' },
            { titulo: 'Inventario y Compras', href: '/inventario' },
            { titulo: 'Proveedores', href: '/inventario/proveedores' },
            { titulo: 'Nuevo' },
          ]}
        />
        <header>
          <h1 className="text-xl font-semibold text-nh-strong">Nuevo proveedor</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">Quien crea un proveedor nunca podrá autorizar pagos a ese proveedor (control antifraude).</p>
        </header>
        <FormProveedor />
      </div>
    </ProtegerModulo>
  );
}