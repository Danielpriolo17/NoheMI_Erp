'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Plus, Search, Truck } from 'lucide-react';
import { ListaProveedores } from '@nohemi/contracts';
import { Alerta, Badge, Boton, Card, Selector, cn } from '@nohemi/ui';
import { Migas } from '@/components/comun/Migas';
import { useDiferido } from '@/hooks/useDiferido';
import { useRecurso } from '@/hooks/useRecurso';
import { formatoPorcentaje } from '@/lib/catalogo';
import { useSesion } from '@/lib/sesion/SesionProvider';

const th = 'px-2 py-2 font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-middle first:pl-4 last:pr-4';

/** RF-08 · Maestro de proveedores con sus condiciones comerciales. */
export function PanelProveedores() {
  const router = useRouter();
  const { tienePermiso } = useSesion();
  const [q, setQ] = useState('');
  const [estado, setEstado] = useState<'ACTIVO' | 'INACTIVO' | 'TODOS'>('ACTIVO');
  const qDiferido = useDiferido(q.trim());
  const p = new URLSearchParams({ estado });
  if (qDiferido) p.set('q', qDiferido);
  const lista = useRecurso(`/compras/proveedores?${p.toString()}`, ListaProveedores);
  const filas = lista.datos?.elementos ?? [];

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Inventario y Compras', href: '/inventario' }, { titulo: 'Proveedores' }]} />
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold text-nh-strong">Proveedores</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">NIT verificado, condiciones de pago, tiempos de entrega y descuentos pactados (RF-08).</p>
        </div>
        {tienePermiso('compras:crear') && (
          <Link href="/inventario/proveedores/nuevo" className="inline-flex">
            <Boton icono={<Plus size={15} />} tabIndex={-1}>
              Nuevo proveedor
            </Boton>
          </Link>
        )}
      </header>

      <div className="grid gap-3 md:grid-cols-[1fr_auto]">
        <div className="relative">
          <label htmlFor="buscar-proveedor" className="sr-only">
            Buscar proveedor
          </label>
          <Search size={16} className="pointer-events-none absolute inset-y-0 left-3 my-auto text-nh-muted" aria-hidden />
          <input
            id="buscar-proveedor"
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Razón social o NIT…"
            autoComplete="off"
            className="h-10 w-full rounded-md border border-nh-border bg-nh-canvas pl-9 pr-3 text-sm text-nh-strong outline-none placeholder:text-nh-muted/70 focus:border-nh-primary-bright focus:ring-1 focus:ring-nh-primary-bright"
          />
        </div>
        <Selector
          etiqueta="Estado"
          className="md:w-48 [&_label]:sr-only"
          opciones={[
            { valor: 'ACTIVO', etiqueta: 'Activos' },
            { valor: 'INACTIVO', etiqueta: 'Inactivos' },
            { valor: 'TODOS', etiqueta: 'Todos' },
          ]}
          value={estado}
          onChange={(e) => setEstado(e.target.value as typeof estado)}
        />
      </div>

      {lista.error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{lista.error}</Alerta>}

      <Card icono={<Truck size={20} strokeWidth={1.75} />} titulo="Directorio" descripcion={lista.datos?.hayMas ? 'Se muestran los primeros 100: precise la búsqueda.' : undefined}>
        {lista.datos && filas.length === 0 && <p className="py-10 text-center text-[13px] text-nh-muted">No hay proveedores con este filtro.</p>}
        {filas.length > 0 && (
          <div className={cn('-mx-4 overflow-x-auto', lista.cargando && 'opacity-70')}>
            <table className="w-full min-w-820px text-left text-[12px] tabular-nums">
              <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                <tr>
                  <th scope="col" className={th}>Proveedor</th>
                  <th scope="col" className={th}>Contacto</th>
                  <th scope="col" className={cn(th, 'text-right')}>Plazo</th>
                  <th scope="col" className={cn(th, 'text-right')}>Entrega</th>
                  <th scope="col" className={cn(th, 'text-right')}>Descuento</th>
                  <th scope="col" className={cn(th, 'text-right')}>OC abiertas</th>
                  <th scope="col" className={th}>Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-nh-border">
                {filas.map((x) => (
                  <tr
                    key={x.id}
                    onClick={() => router.push(`/inventario/proveedores/${x.id}`)}
                    className="cursor-pointer text-nh-text hover:bg-white/0.03"
                  >
                    <td className={cn(td, 'max-w-[320px]')}>
                      <Link href={`/inventario/proveedores/${x.id}`} onClick={(e) => e.stopPropagation()} className="block truncate font-medium text-nh-strong hover:underline">
                        {x.razonSocial}
                      </Link>
                      <span className="font-mono text-[11px] text-nh-muted">
                        {x.tipoIdentificacion === 'NIT' ? 'NIT ' : ''}
                        {x.identificacion}
                      </span>
                    </td>
                    <td className={cn(td, 'text-[11px] text-nh-muted')}>
                      <span className="block">{[x.ciudad, x.telefono].filter(Boolean).join(' · ') || '—'}</span>
                      {x.email && <span className="block">{x.email}</span>}
                    </td>
                    <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>{x.plazoDias > 0 ? `${x.plazoDias} d` : 'Contado'}</td>
                    <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>{x.tiempoEntregaDias} d</td>
                    <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>{Number(x.descuentoPactadoPct) > 0 ? formatoPorcentaje(x.descuentoPactadoPct) : '—'}</td>
                    <td className={cn(td, 'text-right font-mono')}>{x.ordenesAbiertas || '—'}</td>
                    <td className={td}>
                      <Badge tono={x.estado === 'ACTIVO' ? 'exito' : 'neutro'}>{x.estado === 'ACTIVO' ? 'Activo' : 'Inactivo'}</Badge>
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