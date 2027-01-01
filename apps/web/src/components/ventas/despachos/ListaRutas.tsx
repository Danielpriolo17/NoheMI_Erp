'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Route } from 'lucide-react';
import { ListaRutas as EsquemaLista, type OpcionesDespacho } from '@nohemi/contracts';
import { Alerta, Badge, Campo, Card, Selector, cn } from '@nohemi/ui';
import { useRecurso } from '@/hooks/useRecurso';
import { ESTADOS_RUTA, formatoKg, formatoM3 } from '@/lib/despachos';
import { formatoFechaSimple } from '@/lib/inventario';

const th = 'px-2 py-2 font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-middle first:pl-4 last:pr-4';

/** RF-16 · Planillas de ruta: activas (planeadas, en cargue y en camino) o cerradas. */
export function ListaRutas({ opciones }: { opciones: OpcionesDespacho }) {
  const router = useRouter();
  const [estado, setEstado] = useState('ACTIVAS');
  const [fecha, setFecha] = useState('');
  const [sucursalId, setSucursalId] = useState('');
  const p = new URLSearchParams({ estado });
  if (fecha) p.set('fecha', fecha);
  if (sucursalId) p.set('sucursalId', sucursalId);
  const lista = useRecurso(`/despachos/rutas?${p.toString()}`, EsquemaLista);
  const filas = lista.datos?.elementos ?? [];

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-[220px_180px_220px]">
        <Selector
          etiqueta="Estado"
          opciones={[
            { valor: 'ACTIVAS', etiqueta: 'Activas' },
            { valor: 'PLANEADA', etiqueta: 'Planeadas' },
            { valor: 'EN_CARGUE', etiqueta: 'En cargue' },
            { valor: 'EN_RUTA', etiqueta: 'En camino' },
            { valor: 'CERRADAS', etiqueta: 'Finalizadas y anuladas' },
          ]}
          value={estado}
          onChange={(e) => setEstado(e.target.value)}
        />
        <Campo etiqueta="Fecha" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
        {opciones.sucursales.length > 1 && (
          <Selector etiqueta="Sede" vacia="Todas" opciones={opciones.sucursales.map((s) => ({ valor: s.id, etiqueta: s.nombre }))} value={sucursalId} onChange={(e) => setSucursalId(e.target.value)} />
        )}
      </div>
      {lista.error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{lista.error}</Alerta>}
      <Card icono={<Route size={20} strokeWidth={1.75} />} titulo="Rutas" descripcion={lista.datos ? `${lista.datos.total} ${lista.datos.total === 1 ? 'ruta' : 'rutas'}` : undefined}>
        {lista.datos && filas.length === 0 && <p className="py-8 text-center text-[13px] text-nh-muted">No hay rutas con este filtro.</p>}
        {filas.length > 0 && (
          <div className={cn('-mx-4 overflow-x-auto', lista.cargando && 'opacity-70')}>
            <table className="w-full min-w-860px text-left text-[12px] tabular-nums">
              <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                <tr>
                  <th scope="col" className={th}>Ruta</th>
                  <th scope="col" className={th}>Fecha</th>
                  <th scope="col" className={th}>Vehículo</th>
                  <th scope="col" className={th}>Conductor</th>
                  <th scope="col" className={cn(th, 'text-right')}>Entregas</th>
                  <th scope="col" className={cn(th, 'text-right')}>Carga</th>
                  <th scope="col" className={th}>Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-nh-border">
                {filas.map((r) => (
                  <tr key={r.id} onClick={() => router.push(`/ventas/despachos/rutas/${r.id}`)} className="cursor-pointer text-nh-text hover:bg-white/0.03">
                    <td className={td}>
                      <Link href={`/ventas/despachos/rutas/${r.id}`} onClick={(e) => e.stopPropagation()} className="font-mono font-semibold text-nh-strong hover:underline">
                        {r.numero}
                      </Link>
                      <span className="block text-[11px] text-nh-muted">{r.zona?.nombre ?? 'Varias zonas'}</span>
                    </td>
                    <td className={cn(td, 'font-mono')}>{formatoFechaSimple(r.fecha)}</td>
                    <td className={td}>
                      <span className="font-mono font-semibold text-nh-strong">{r.vehiculo.placa}</span>
                      <span className="block text-[11px] text-nh-muted">{r.vehiculo.tipo === 'TERCERO' ? 'Tercerizado' : (r.vehiculo.descripcion ?? 'Propio')}</span>
                    </td>
                    <td className={td}>{r.conductor.nombre}</td>
                    <td className={cn(td, 'text-right font-mono')}>
                      {r.entregas}
                      {r.estado === 'EN_CARGUE' && <span className="block text-[11px] text-nh-muted">{r.validadas} en portería</span>}
                    </td>
                    <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>
                      {formatoKg(r.pesoKg)}
                      <span className="block text-[11px] text-nh-muted">{formatoM3(r.volumenM3)}</span>
                    </td>
                    <td className={td}>
                      <Badge tono={ESTADOS_RUTA[r.estado].tono}>{ESTADOS_RUTA[r.estado].etiqueta}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}