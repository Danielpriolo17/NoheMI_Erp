'use client';

import Link from 'next/link';
import { PackageCheck } from 'lucide-react';
import { OcDetalle } from '@nohemi/contracts';
import { Card } from '@nohemi/ui';
import { Cargando } from '@/components/comun/Cargando';
import { useRecurso } from '@/hooks/useRecurso';
import { FormRecepcion } from './FormRecepcion';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Abre el conteo solo si la OC tiene mercancía por recibir y ninguna recepción en revisión. */
export function RecibirOrden({ id }: { id: string }) {
  const orden = useRecurso(UUID.test(id) ? `/compras/ordenes/${id}` : null, OcDetalle);
  if (!UUID.test(id) || orden.error) {
    return (
      <div className="mx-auto max-w-xl pt-10">
        <Card icono={<PackageCheck size={20} strokeWidth={1.75} />} titulo="Orden de compra no encontrada" descripcion={orden.error ?? 'La dirección no corresponde a una orden por recibir.'} />
      </div>
    );
  }
  const o = orden.datos;
  if (!o) return <Cargando mensaje="Cargando orden de compra…" />;
  const pendiente = o.recepciones.find((r) => r.estado === 'PENDIENTE_APROBACION' || r.estado === 'EN_CONTEO');
  const abierta = o.estado === 'APROBADA' || o.estado === 'RECIBIDA_PARCIAL';
  if (!abierta || pendiente) {
    return (
      <div className="mx-auto max-w-xl pt-10">
        <Card
          icono={<PackageCheck size={20} strokeWidth={1.75} />}
          titulo={pendiente ? `${o.numero} tiene una recepción en revisión` : `${o.numero} no tiene mercancía por recibir`}
          descripcion={pendiente ? `La recepción ${pendiente.numero} espera la aprobación de un gerente. Cuando se decida, podrá registrar otra.` : 'La orden ya fue recibida, cerrada o anulada.'}
        >
          <Link href={pendiente ? `/inventario/recepciones/${pendiente.id}` : `/inventario/compras/${o.id}`} className="text-[13px] text-nh-primary-bright hover:underline">
            {pendiente ? `Ver ${pendiente.numero}` : 'Ver la orden'}
          </Link>
        </Card>
      </div>
    );
  }
  return <FormRecepcion orden={o} />;
}