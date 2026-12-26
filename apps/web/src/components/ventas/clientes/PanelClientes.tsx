'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Plus, Search, Users } from 'lucide-react';
import { ListaClientes, NOMBRES_SEGMENTO, type SegmentoCliente } from '@nohemi/contracts';
import { Alerta, Badge, Boton, Card, Selector, cn } from '@nohemi/ui';
import { Migas } from '@/components/comun/Migas';
import { useDiferido } from '@/hooks/useDiferido';
import { useRecurso } from '@/hooks/useRecurso';
import { formatoPesos } from '@/lib/formato';
import { TONO_SEGMENTO } from '@/lib/precios';
import { useSesion } from '@/lib/sesion/SesionProvider';
import { InsigniaCredito } from './EstadoCreditoCliente';

const th = 'px-2 py-2 font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-middle first:pl-4 last:pr-4';
type Credito = 'TODOS' | 'CREDITO' | 'CONTADO' | 'BLOQUEADOS';
type Estado = 'ACTIVO' | 'INACTIVO' | 'TODOS';

/** RF-12 · Directorio de clientes con su segmento, lista de precios y estado del cupo. */
export function PanelClientes() {
  const router = useRouter();
  const { tienePermiso } = useSesion();
  const [q, setQ] = useState('');
  const [segmento, setSegmento] = useState<SegmentoCliente | ''>('');
  const [credito, setCredito] = useState<Credito>('TODOS');
  const [estado, setEstado] = useState<Estado>('ACTIVO');
  const qDiferido = useDiferido(q.trim());
  const p = new URLSearchParams({ estado, credito });
  if (segmento) p.set('segmento', segmento);
  if (qDiferido) p.set('q', qDiferido);
  const lista = useRecurso(`/ventas/clientes?${p.toString()}`, ListaClientes);
  const filas = lista.datos?.elementos ?? [];
  const puedeCrear = tienePermiso('cotizaciones:crear') || tienePermiso('facturacion:crear') || tienePermiso('finanzas:editar');

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Ventas y POS', href: '/ventas' }, { titulo: 'Clientes' }]} />
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold text-nh-strong">Clientes</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">Segmento, lista de precios, cupo de crédito y mora, obras y personas autorizadas para retirar material (RF-12).</p>
        </div>
        {puedeCrear && (
          <Link href="/ventas/clientes/nuevo" className="inline-flex">
            <Boton icono={<Plus size={15} />} tabIndex={-1}>
              Nuevo cliente
            </Boton>
          </Link>
        )}
      </header>

      <div className="grid gap-3 md:grid-cols-[1fr_auto_auto_auto]">
        <div className="relative">
          <label htmlFor="buscar-cliente" className="sr-only">
            Buscar cliente
          </label>
          <Search size={16} className="pointer-events-none absolute inset-y-0 left-3 my-auto text-nh-muted" aria-hidden />
          <input
            id="buscar-cliente"
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Nombre, razón social o NIT / cédula…"
            autoComplete="off"
            className="h-10 w-full rounded-md border border-nh-border bg-nh-canvas pl-9 pr-3 text-sm text-nh-strong outline-none placeholder:text-nh-muted/70 focus:border-nh-primary-bright focus:ring-1 focus:ring-nh-primary-bright"
          />
        </div>
        <Selector
          etiqueta="Segmento"
          className="md:w-52 [&_label]:sr-only"
          vacia="Todos los segmentos"
          opciones={(Object.keys(NOMBRES_SEGMENTO) as SegmentoCliente[]).map((x) => ({ valor: x, etiqueta: NOMBRES_SEGMENTO[x] }))}
          value={segmento}
          onChange={(e) => setSegmento(e.target.value as SegmentoCliente | '')}
        />
        <Selector
          etiqueta="Crédito"
          className="md:w-48 [&_label]:sr-only"
          opciones={[
            { valor: 'TODOS', etiqueta: 'Contado y crédito' },
            { valor: 'CREDITO', etiqueta: 'Con cupo de crédito' },
            { valor: 'CONTADO', etiqueta: 'Solo contado' },
            { valor: 'BLOQUEADOS', etiqueta: 'Bloqueados (mora o cartera)' },
          ]}
          value={credito}
          onChange={(e) => setCredito(e.target.value as Credito)}
        />
        <Selector
          etiqueta="Estado"
          className="md:w-36 [&_label]:sr-only"
          opciones={[
            { valor: 'ACTIVO', etiqueta: 'Activos' },
            { valor: 'INACTIVO', etiqueta: 'Inactivos' },
            { valor: 'TODOS', etiqueta: 'Todos' },
          ]}
          value={estado}
          onChange={(e) => setEstado(e.target.value as Estado)}
        />
      </div>

      {lista.error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{lista.error}</Alerta>}

      <Card icono={<Users size={20} strokeWidth={1.75} />} titulo="Directorio" descripcion={lista.datos?.hayMas ? 'Se muestran los primeros 100: precise la búsqueda.' : undefined}>
        {lista.datos && filas.length === 0 && <p className="py-10 text-center text-[13px] text-nh-muted">No hay clientes con este filtro.</p>}
        {filas.length > 0 && (
          <div className={cn('-mx-4 overflow-x-auto', lista.cargando && 'opacity-70')}>
            <table className="w-full min-w-900px text-left text-[12px] tabular-nums">
              <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                <tr>
                  <th scope="col" className={th}>Cliente</th>
                  <th scope="col" className={th}>Contacto</th>
                  <th scope="col" className={th}>Segmento y lista</th>
                  <th scope="col" className={cn(th, 'text-right')}>Cupo</th>
                  <th scope="col" className={cn(th, 'text-right')}>Disponible</th>
                  <th scope="col" className={th}>Crédito</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-nh-border">
                {filas.map((x) => (
                  <tr key={x.id} onClick={() => router.push(`/ventas/clientes/${x.id}`)} className={cn('cursor-pointer text-nh-text hover:bg-white/0.03', x.estado === 'INACTIVO' && 'opacity-60')}>
                    <td className={cn(td, 'max-w-300px')}>
                      <Link href={`/ventas/clientes/${x.id}`} onClick={(e) => e.stopPropagation()} className="block truncate font-medium text-nh-strong hover:underline">
                        {x.razonSocial}
                      </Link>
                      <span className="font-mono text-[11px] text-nh-muted">
                        {x.tipoIdentificacion === 'NIT' ? 'NIT ' : `${x.tipoIdentificacion} `}
                        {x.identificacion}
                      </span>
                    </td>
                    <td className={cn(td, 'text-[11px] text-nh-muted')}>
                      <span className="block">{[x.ciudad, x.telefono].filter(Boolean).join(' · ') || '—'}</span>
                      {x.email && <span className="block truncate">{x.email}</span>}
                    </td>
                    <td className={td}>
                      <Badge tono={TONO_SEGMENTO[x.segmento]}>{NOMBRES_SEGMENTO[x.segmento]}</Badge>
                      <span className="mt-0.5 block text-[11px] text-nh-muted">{x.lista.nombre}</span>
                    </td>
                    <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>{Number(x.cupoCredito) > 0 ? formatoPesos(x.cupoCredito) : '—'}</td>
                    <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>
                      {Number(x.cupoCredito) > 0 ? formatoPesos(x.disponible) : '—'}
                      {Number(x.cupoCredito) > 0 && <span className="block text-[10px] text-nh-muted">{x.plazoDias} días</span>}
                    </td>
                    <td className={td}>
                      <InsigniaCredito estado={x.estadoCredito} />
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