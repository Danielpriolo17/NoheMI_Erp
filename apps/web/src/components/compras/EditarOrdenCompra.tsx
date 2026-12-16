'use client';

import Link from 'next/link';
import { FileText } from 'lucide-react';
import { OcDetalle } from '@nohemi/contracts';
import { Card } from '@nohemi/ui';
import { Cargando } from '@/components/comun/Cargando';
import { useRecurso } from '@/hooks/useRecurso';
import { FormOrdenCompra } from './FormOrdenCompra';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Carga la OC y abre el formulario solo si sigue en borrador. */
export function EditarOrdenCompra({ id }: { id: string }) {
  const orden = useRecurso(UUID.test(id) ? `/compras/ordenes/${id}` : null, OcDetalle);
  if (!UUID.test(id) || orden.error) {
    return (
      <div className="mx-auto max-w-xl pt-10">
        <Card icono={<FileText size={20} strokeWidth={1.75} />} titulo="Orden de compra no encontrada" descripcion={orden.error ?? 'La dirección no corresponde a una orden de compra.'} />
      </div>
    );
  }
  if (!orden.datos) return <Cargando mensaje="Cargando orden de compra…" />;
  if (orden.datos.estado !== 'BORRADOR') {
    return (
      <div className="mx-auto max-w-xl pt-10">
        <Card icono={<FileText size={20} strokeWidth={1.75} />} titulo={`${orden.datos.numero} ya no es un borrador`} descripcion="Una orden aprobada es un compromiso con el proveedor y no se edita.">
          <Link href={`/inventario/compras/${id}`} className="text-[13px] text-nh-primary-bright hover:underline">
            Ver la orden
          </Link>
        </Card>
      </div>
    );
  }
  return <FormOrdenCompra orden={orden.datos} />;
}