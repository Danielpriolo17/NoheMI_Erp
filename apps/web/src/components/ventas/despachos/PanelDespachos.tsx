'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { AlertTriangle } from 'lucide-react';
import { OpcionesDespacho } from '@nohemi/contracts';
import { Alerta, cn } from '@nohemi/ui';
import { Migas } from '@/components/comun/Migas';
import { useRecurso } from '@/hooks/useRecurso';
import { ListaRutas } from './ListaRutas';
import { MaestrosFlota } from './MaestrosFlota';
import { PorDespachar } from './PorDespachar';

type Vista = 'pendientes' | 'rutas' | 'flota';
const PESTANAS: readonly { id: Vista; titulo: string }[] = [
  { id: 'pendientes', titulo: 'Por despachar' },
  { id: 'rutas', titulo: 'Rutas' },
  { id: 'flota', titulo: 'Vehículos y zonas' },
];

/** RF-16 · Logística de despachos: domicilios por despachar, planillas de ruta y maestros de reparto. */
export function PanelDespachos() {
  const router = useRouter();
  const ruta = usePathname();
  const params = useSearchParams();
  const vista: Vista = (['rutas', 'flota'] as const).find((x) => x === params.get('vista')) ?? 'pendientes';
  const opciones = useRecurso('/despachos/opciones', OpcionesDespacho);

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Ventas y POS', href: '/ventas' }, { titulo: 'Despachos y rutas' }]} />
      <header>
        <h1 className="text-xl font-semibold text-nh-strong">Despachos y rutas</h1>
        <p className="mt-0.5 text-[13px] text-nh-muted">
          Agrupe los domicilios alistados por zona y capacidad del vehículo, asigne conductor y confirme el cargue. Cada entrega sale por portería con su QR (RF-16).
        </p>
      </header>
      <div role="tablist" aria-label="Vistas de despachos" className="flex gap-1 border-b border-nh-border">
        {PESTANAS.map((p) => (
          <button
            key={p.id}
            type="button"
            role="tab"
            aria-selected={vista === p.id}
            onClick={() => router.replace(p.id === 'pendientes' ? ruta : `${ruta}?vista=${p.id}`)}
            className={cn(
              '-mb-px border-b-2 px-3 py-2 text-[13px] font-medium',
              vista === p.id ? 'border-nh-primary-bright text-nh-strong' : 'border-transparent text-nh-muted hover:text-nh-text',
            )}
          >
            {p.titulo}
          </button>
        ))}
      </div>
      {opciones.error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{opciones.error}</Alerta>}
      {opciones.datos && vista === 'pendientes' && <PorDespachar opciones={opciones.datos} />}
      {opciones.datos && vista === 'rutas' && <ListaRutas opciones={opciones.datos} />}
      {opciones.datos && vista === 'flota' && <MaestrosFlota opciones={opciones.datos} onCambio={() => void opciones.recargar()} />}
    </div>
  );
}