'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, PackageX } from 'lucide-react';
import { MaestrosCatalogo, ProductoDetalle } from '@nohemi/contracts';
import { Alerta, Card } from '@nohemi/ui';
import { FichaProducto } from '@/components/catalogo/FichaProducto';
import { Cargando } from '@/components/comun/Cargando';
import { useRecurso } from '@/hooks/useRecurso';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Carga la ficha y los maestros; la ficha se vuelve a montar con cada versión guardada. */
export function ContenedorFicha({ id, recienCreado }: { id: string; recienCreado: boolean }) {
  const valido = UUID.test(id);
  const producto = useRecurso(valido ? `/catalogo/productos/${id}` : null, ProductoDetalle);
  const maestros = useRecurso('/catalogo/maestros', MaestrosCatalogo);
  const [aviso, setAviso] = useState<string | null>(recienCreado ? 'Producto registrado. Ya está disponible para compras y ventas.' : null);

  // El aviso de alta se muestra una vez: se limpia la URL
  useEffect(() => {
    if (recienCreado) window.history.replaceState(null, '', window.location.pathname);
  }, [recienCreado]);

  const error = producto.error ?? maestros.error;
  if (!valido || (producto.error && !producto.datos)) {
    return (
      <div className="mx-auto max-w-xl pt-10">
        <Card
          icono={<PackageX size={20} strokeWidth={1.75} />}
          titulo="Producto no encontrado"
          descripcion={valido ? (producto.error ?? undefined) : 'La dirección no corresponde a un producto del catálogo.'}
          extra={
            <Link href="/inventario/productos" className="text-[13px] text-nh-primary-bright hover:underline">
              Ir al catálogo
            </Link>
          }
        />
      </div>
    );
  }
  if (!producto.datos || !maestros.datos) {
    return error ? (
      <Alerta tono="peligro" icono={<AlertTriangle size={15} />} className="mx-auto max-w-7xl">
        {error}
      </Alerta>
    ) : (
      <Cargando mensaje="Cargando ficha del producto…" />
    );
  }

  return (
    <>
      {error && (
        <Alerta tono="peligro" icono={<AlertTriangle size={15} />} className="mx-auto mb-4 max-w-7xl">
          {error}
        </Alerta>
      )}
      <FichaProducto
        key={`${producto.datos.id}-${producto.datos.version}`}
        producto={producto.datos}
        maestros={maestros.datos}
        avisoInicial={aviso}
        onGuardado={async () => {
          setAviso('Cambios guardados.');
          await producto.recargar();
        }}
        onRecargar={async () => {
          setAviso(null);
          await Promise.all([producto.recargar(), maestros.recargar()]);
        }}
      />
    </>
  );
}