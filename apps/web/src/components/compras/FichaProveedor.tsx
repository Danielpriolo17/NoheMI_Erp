'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { CheckCircle2, FileText, Package, Truck } from 'lucide-react';
import { ProveedorDetalle } from '@nohemi/contracts';
import { Alerta, Badge, Boton, Card } from '@nohemi/ui';
import { Cargando } from '@/components/comun/Cargando';
import { Migas } from '@/components/comun/Migas';
import { useRecurso } from '@/hooks/useRecurso';
import { rutaProducto } from '@/lib/catalogo';
import { formatoCosto, formatoFechaHora } from '@/lib/inventario';
import { useSesion } from '@/lib/sesion/SesionProvider';
import { FormProveedor } from './FormProveedor';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** RF-08 · Ficha del proveedor: datos, condiciones y lo que suministra. */
export function FichaProveedor({ id, recienCreado }: { id: string; recienCreado: boolean }) {
  const { tienePermiso } = useSesion();
  const proveedor = useRecurso(UUID.test(id) ? `/compras/proveedores/${id}` : null, ProveedorDetalle);

  useEffect(() => {
    if (recienCreado) window.history.replaceState(null, '', window.location.pathname);
  }, [recienCreado]);

  if (!UUID.test(id) || (proveedor.error && !proveedor.datos)) {
    return (
      <div className="mx-auto max-w-xl pt-10">
        <Card icono={<Truck size={20} strokeWidth={1.75} />} titulo="Proveedor no encontrado" descripcion={proveedor.error ?? 'La dirección no corresponde a un proveedor.'} />
      </div>
    );
  }
  const p = proveedor.datos;
  if (!p) return <Cargando mensaje="Cargando proveedor…" />;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Migas
        items={[
          { titulo: 'Inicio', href: '/' },
          { titulo: 'Inventario y Compras', href: '/inventario' },
          { titulo: 'Proveedores', href: '/inventario/proveedores' },
          { titulo: p.razonSocial },
        ]}
      />
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold text-nh-strong">
            {p.razonSocial}
            <Badge tono={p.estado === 'ACTIVO' ? 'exito' : 'neutro'}>{p.estado === 'ACTIVO' ? 'Activo' : 'Inactivo'}</Badge>
          </h1>
          <p className="mt-0.5 font-mono text-[13px] text-nh-muted">
            {p.tipoIdentificacion === 'NIT' ? 'NIT ' : ''}
            {p.identificacion}
            <span className="font-sans"> · creado por {p.creadoPor} el {formatoFechaHora(p.creadoEn)}</span>
          </p>
        </div>
        <Link href={`/inventario/compras?proveedor=${p.id}`} className="inline-flex">
          <Boton variante="secundario" icono={<FileText size={15} />} tabIndex={-1}>
            Órdenes de compra{p.ordenesAbiertas > 0 ? ` (${p.ordenesAbiertas} abiertas)` : ''}
          </Boton>
        </Link>
      </header>

      {recienCreado && (
        <Alerta tono="exito" icono={<CheckCircle2 size={15} />}>
          Proveedor creado. Ya puede emitirle órdenes de compra.
        </Alerta>
      )}

      <FormProveedor key={p.creadoEn} proveedor={p} soloLectura={!tienePermiso('compras:editar')} onGuardado={() => void proveedor.recargar()} />

      <Card icono={<Package size={20} strokeWidth={1.75} />} titulo="Productos que suministra" descripcion="Se asocian al aprobar órdenes de compra; el último costo se actualiza al recibir la mercancía.">
        {p.productos.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-nh-muted">Aún no se le ha comprado ningún producto.</p>
        ) : (
          <ul className="-mx-4 divide-y divide-nh-border border-y border-nh-border text-[12px]">
            {p.productos.map((x) => (
              <li key={x.producto.id} className="flex items-center gap-3 px-4 py-2">
                <span className="min-w-0 flex-1">
                  <Link href={rutaProducto(x.producto.id)} className="font-mono font-semibold text-nh-strong hover:underline">
                    {x.producto.sku}
                  </Link>{' '}
                  <span className="text-nh-text">{x.producto.nombre}</span>
                  {x.referenciaProveedor && <span className="block font-mono text-[11px] text-nh-muted">Ref. proveedor {x.referenciaProveedor}</span>}
                </span>
                {x.ultimoCosto !== undefined && (
                  <span className="text-right font-mono tabular-nums">
                    <span className="block text-nh-strong">{Number(x.ultimoCosto) > 0 ? formatoCosto(x.ultimoCosto) : '—'}</span>
                    <span className="block text-[10px] text-nh-muted">último costo / {x.producto.unidadBase}</span>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}