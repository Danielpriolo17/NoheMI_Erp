'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, BarChart3, ChevronLeft, ChevronRight, FileText, Plus, Search } from 'lucide-react';
import { type EstadoCotizacion, ListaCotizaciones, OpcionesCotizacion } from '@nohemi/contracts';
import { Alerta, Badge, Boton, Card, IconButton, Selector, cn } from '@nohemi/ui';
import { Migas } from '@/components/comun/Migas';
import { useDiferido } from '@/hooks/useDiferido';
import { useRecurso } from '@/hooks/useRecurso';
import { ESTADOS_COTIZACION, fechaCotizacion } from '@/lib/cotizaciones';
import { formatoPesos } from '@/lib/formato';
import { useSesion } from '@/lib/sesion/SesionProvider';

const th = 'px-2 py-2 font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-middle first:pl-4 last:pr-4';
type Filtro = EstadoCotizacion | 'TODAS' | 'ABIERTAS';

/** RF-13 · Bandeja de cotizaciones: abiertas por defecto, con búsqueda por número o cliente. */
export function PanelCotizaciones() {
  const router = useRouter();
  const { tienePermiso } = useSesion();
  const opciones = useRecurso('/ventas/cotizaciones/opciones', OpcionesCotizacion);
  const [q, setQ] = useState('');
  const [estado, setEstado] = useState<Filtro>('ABIERTAS');
  const [vendedorId, setVendedorId] = useState('');
  const [pagina, setPagina] = useState(1);
  const qDiferido = useDiferido(q.trim());
  const p = new URLSearchParams({ estado, pagina: String(pagina) });
  if (qDiferido) p.set('q', qDiferido);
  if (vendedorId) p.set('vendedorId', vendedorId);
  const lista = useRecurso(`/ventas/cotizaciones?${p.toString()}`, ListaCotizaciones);
  const filas = lista.datos?.elementos ?? [];
  const paginas = lista.datos ? Math.max(1, Math.ceil(lista.datos.total / lista.datos.porPagina)) : 1;
  const vendedores = opciones.datos?.vendedores ?? [];

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Ventas y POS', href: '/ventas' }, { titulo: 'Cotizaciones' }]} />
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold text-nh-strong">Cotizaciones</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">Documentos numerados con vigencia, sin descontar inventario; se convierten total o parcialmente en preventa (RF-13).</p>
        </div>
        <Link href="/ventas/cotizaciones/conversion" className="inline-flex">
          <Boton variante="secundario" icono={<BarChart3 size={15} />} tabIndex={-1}>
            Tasa de conversión
          </Boton>
        </Link>
        {tienePermiso('cotizaciones:crear') && (
          <Link href="/ventas/cotizaciones/nueva" className="inline-flex">
            <Boton icono={<Plus size={15} />} tabIndex={-1}>
              Nueva cotización
            </Boton>
          </Link>
        )}
      </header>

      <div className={cn('grid gap-3', vendedores.length ? 'md:grid-cols-[1fr_220px_220px]' : 'md:grid-cols-[1fr_220px]')}>
        <div className="relative">
          <label htmlFor="buscar-cotizacion" className="sr-only">
            Buscar cotización
          </label>
          <Search size={16} className="pointer-events-none absolute inset-y-0 left-3 my-auto text-nh-muted" aria-hidden />
          <input
            id="buscar-cotizacion"
            autoFocus
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPagina(1);
            }}
            placeholder="Número, cliente o NIT…"
            autoComplete="off"
            className="h-10 w-full rounded-md border border-nh-border bg-nh-canvas pl-9 pr-3 text-sm text-nh-strong outline-none placeholder:text-nh-muted/70 focus:border-nh-primary-bright focus:ring-1 focus:ring-nh-primary-bright"
          />
        </div>
        <Selector
          etiqueta="Estado"
          className="[&_label]:sr-only"
          opciones={[
            { valor: 'ABIERTAS', etiqueta: 'Abiertas (vigentes)' },
            { valor: 'BORRADOR', etiqueta: 'Borradores' },
            { valor: 'EMITIDA', etiqueta: 'Emitidas' },
            { valor: 'CONVERTIDA_PARCIAL', etiqueta: 'Convertidas en parte' },
            { valor: 'CONVERTIDA', etiqueta: 'Convertidas' },
            { valor: 'VENCIDA', etiqueta: 'Vencidas' },
            { valor: 'ANULADA', etiqueta: 'Anuladas' },
            { valor: 'TODAS', etiqueta: 'Todas' },
          ]}
          value={estado}
          onChange={(e) => {
            setEstado(e.target.value as Filtro);
            setPagina(1);
          }}
        />
        {vendedores.length > 0 && (
          <Selector
            etiqueta="Vendedor"
            className="[&_label]:sr-only"
            vacia="Todos los vendedores"
            opciones={vendedores.map((v) => ({ valor: v.id, etiqueta: v.nombre }))}
            value={vendedorId}
            onChange={(e) => {
              setVendedorId(e.target.value);
              setPagina(1);
            }}
          />
        )}
      </div>

      {lista.error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{lista.error}</Alerta>}

      <Card
        icono={<FileText size={20} strokeWidth={1.75} />}
        titulo="Bandeja"
        descripcion={lista.datos ? `${lista.datos.total} ${lista.datos.total === 1 ? 'cotización' : 'cotizaciones'}` : undefined}
        extra={
          paginas > 1 && (
            <div className="flex items-center gap-1 text-[12px] text-nh-muted">
              <IconButton etiqueta="Página anterior" disabled={pagina <= 1} onClick={() => setPagina((x) => x - 1)} className="size-7 hover:bg-white/5">
                <ChevronLeft size={15} />
              </IconButton>
              {pagina} / {paginas}
              <IconButton etiqueta="Página siguiente" disabled={pagina >= paginas} onClick={() => setPagina((x) => x + 1)} className="size-7 hover:bg-white/5">
                <ChevronRight size={15} />
              </IconButton>
            </div>
          )
        }
      >
        {lista.datos && filas.length === 0 && <p className="py-10 text-center text-[13px] text-nh-muted">No hay cotizaciones con este filtro.</p>}
        {filas.length > 0 && (
          <div className={cn('-mx-4 overflow-x-auto', lista.cargando && 'opacity-70')}>
            <table className="w-full min-w-900px text-left text-[12px] tabular-nums">
              <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                <tr>
                  <th scope="col" className={th}>Número</th>
                  <th scope="col" className={th}>Cliente y obra</th>
                  <th scope="col" className={th}>Vendedor</th>
                  <th scope="col" className={th}>Válida hasta</th>
                  <th scope="col" className={cn(th, 'text-right')}>Total</th>
                  <th scope="col" className={th}>Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-nh-border">
                {filas.map((x) => (
                  <tr key={x.id} onClick={() => router.push(`/ventas/cotizaciones/${x.id}`)} className="cursor-pointer text-nh-text hover:bg-white/0.03">
                    <td className={td}>
                      <Link href={`/ventas/cotizaciones/${x.id}`} onClick={(e) => e.stopPropagation()} className="font-mono font-semibold text-nh-strong hover:underline">
                        {x.numero}
                      </Link>
                      <span className="block text-[11px] text-nh-muted">{x.sucursal}</span>
                    </td>
                    <td className={cn(td, 'max-w-300px')}>
                      <span className="block truncate font-medium text-nh-strong">{x.cliente.razonSocial}</span>
                      <span className="block truncate text-[11px] text-nh-muted">{x.obra ?? x.cliente.identificacion}</span>
                    </td>
                    <td className={cn(td, 'text-[11px]')}>{x.vendedor.nombre}</td>
                    <td className={cn(td, 'whitespace-nowrap font-mono text-[11px]')}>{x.estado === 'BORRADOR' ? '—' : fechaCotizacion(x.vigenteHasta)}</td>
                    <td className={cn(td, 'whitespace-nowrap text-right font-mono font-semibold text-nh-strong')}>{formatoPesos(x.total)}</td>
                    <td className={td}>
                      <div className="flex flex-wrap items-center gap-1">
                        <Badge tono={ESTADOS_COTIZACION[x.estado].tono}>{ESTADOS_COTIZACION[x.estado].etiqueta}</Badge>
                        {x.reservada && <Badge tono="primario">Reserva</Badge>}
                        {x.estado === 'CONVERTIDA_PARCIAL' && <span className="text-[10px] text-nh-muted">{x.convertidoPct} %</span>}
                      </div>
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