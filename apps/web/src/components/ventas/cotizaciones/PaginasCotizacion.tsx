'use client';

import { FileText, Lock } from 'lucide-react';
import { CotizacionDetalle } from '@nohemi/contracts';
import { Card } from '@nohemi/ui';
import { Cargando } from '@/components/comun/Cargando';
import { Migas } from '@/components/comun/Migas';
import { useRecurso } from '@/hooks/useRecurso';
import { useSesion } from '@/lib/sesion/SesionProvider';
import { EditorCotizacion } from './EditorCotizacion';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function Aviso({ titulo, descripcion }: { titulo: string; descripcion: string }) {
  return (
    <div className="mx-auto max-w-xl pt-10">
      <Card icono={<Lock size={20} strokeWidth={1.75} />} titulo={titulo} descripcion={descripcion} />
    </div>
  );
}

/** RF-13 · Nueva cotización (desde la ficha del cliente llega con ?cliente=). */
export function NuevaCotizacion({ clienteInicial }: { clienteInicial?: string }) {
  const { tienePermiso } = useSesion();
  if (!tienePermiso('cotizaciones:crear')) return <Aviso titulo="Acceso restringido" descripcion="Su rol no crea cotizaciones." />;
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Ventas y POS', href: '/ventas' }, { titulo: 'Cotizaciones', href: '/ventas/cotizaciones' }, { titulo: 'Nueva' }]} />
      <header>
        <h1 className="text-xl font-semibold text-nh-strong">Nueva cotización</h1>
        <p className="mt-0.5 text-[13px] text-nh-muted">Se guarda como borrador; al emitirla se numera su vigencia y, si lo pide, se reserva el inventario.</p>
      </header>
      <EditorCotizacion clienteInicial={clienteInicial && UUID.test(clienteInicial) ? clienteInicial : undefined} />
    </div>
  );
}

/** RF-13 · Edición del borrador. */
export function EditarCotizacion({ id }: { id: string }) {
  const cot = useRecurso(UUID.test(id) ? `/ventas/cotizaciones/${id}` : null, CotizacionDetalle);
  if (!UUID.test(id) || (cot.error && !cot.datos)) {
    return (
      <div className="mx-auto max-w-xl pt-10">
        <Card icono={<FileText size={20} strokeWidth={1.75} />} titulo="Cotización no encontrada" descripcion={cot.error ?? 'La dirección no corresponde a una cotización.'} />
      </div>
    );
  }
  const c = cot.datos;
  if (!c) return <Cargando mensaje="Cargando cotización…" />;
  if (!c.permisos.editar) return <Aviso titulo="No se puede editar" descripcion="Solo se edita una cotización en borrador, y solo la suya. Duplíquela para hacer una nueva." />;
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Migas
        items={[
          { titulo: 'Inicio', href: '/' },
          { titulo: 'Ventas y POS', href: '/ventas' },
          { titulo: 'Cotizaciones', href: '/ventas/cotizaciones' },
          { titulo: c.numero, href: `/ventas/cotizaciones/${c.id}` },
          { titulo: 'Editar' },
        ]}
      />
      <header>
        <h1 className="text-xl font-semibold text-nh-strong">
          Editar <span className="font-mono">{c.numero}</span>
        </h1>
      </header>
      <EditorCotizacion cotizacion={c} />
    </div>
  );
}