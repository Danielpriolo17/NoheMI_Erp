'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, ChevronLeft, ChevronRight, Plus, ReceiptText, Search } from 'lucide-react';
import { type EstadoPreventa, ListaPreventas } from '@nohemi/contracts';
import { Alerta, Badge, Boton, Card, IconButton, Selector, cn } from '@nohemi/ui';
import { Migas } from '@/components/comun/Migas';
import { useDiferido } from '@/hooks/useDiferido';
import { useRecurso } from '@/hooks/useRecurso';
import { formatoPesos } from '@/lib/formato';
import { formatoFechaHora } from '@/lib/inventario';
import { ESTADOS_PREVENTA, pareceTicket, vencimientoTicket } from '@/lib/preventas';
import { useSesion } from '@/lib/sesion/SesionProvider';

const th = 'px-2 py-2 font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-middle first:pl-4 last:pr-4';
type Filtro = EstadoPreventa | 'TODAS' | 'ABIERTAS';

/**
 * RF-14a · Tickets de preventa: el vendedor ve los suyos y la caja la fila de su sede. Escanear un
 * ticket en el buscador abre su detalle.
 */
export function PanelPreventas() {
  const router = useRouter();
  const { tienePermiso } = useSesion();
  const [q, setQ] = useState('');
  const [estado, setEstado] = useState<Filtro>('ABIERTAS');
  const [pagina, setPagina] = useState(1);
  const qDiferido = useDiferido(q.trim());
  const p = new URLSearchParams({ estado, pagina: String(pagina) });
  if (qDiferido) p.set('q', qDiferido);
  const lista = useRecurso(`/ventas/preventas?${p.toString()}`, ListaPreventas);
  const filas = lista.datos?.elementos ?? [];
  const paginas = lista.datos ? Math.max(1, Math.ceil(lista.datos.total / lista.datos.porPagina)) : 1;

  if (!tienePermiso('cotizaciones:leer') && !tienePermiso('facturacion:leer')) {
    return (
      <div className="mx-auto max-w-xl pt-10">
        <Card icono={<ReceiptText size={20} strokeWidth={1.75} />} titulo="Acceso restringido" descripcion="Su rol no consulta preventas." />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Ventas y POS', href: '/ventas' }, { titulo: 'Preventas' }]} />
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold text-nh-strong">Preventas de mostrador</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">Tickets que esperan cobro en caja. No descuentan inventario hasta que se cobran (RF-14).</p>
        </div>
        {tienePermiso('cotizaciones:crear') && (
          <Link href="/ventas/preventas/nueva" className="inline-flex">
            <Boton icono={<Plus size={15} />} tabIndex={-1}>
              Nueva preventa
            </Boton>
          </Link>
        )}
      </header>

      <div className="grid gap-3 md:grid-cols-[1fr_220px]">
        <form
          className="relative"
          onSubmit={(e) => {
            e.preventDefault();
            // El lector de la caja escribe el ticket y Enter: si hay una sola coincidencia, se abre
            const unico = filas.length === 1 ? filas[0] : undefined;
            if (pareceTicket(q) && unico) router.push(`/ventas/preventas/${unico.id}`);
          }}
        >
          <label htmlFor="buscar-preventa" className="sr-only">
            Buscar preventa
          </label>
          <Search size={16} className="pointer-events-none absolute inset-y-0 left-3 my-auto text-nh-muted" aria-hidden />
          <input
            id="buscar-preventa"
            autoFocus
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPagina(1);
            }}
            placeholder="Escanee el ticket o busque por cliente o vendedor…"
            autoComplete="off"
            className="h-10 w-full rounded-md border border-nh-border bg-nh-canvas pl-9 pr-3 text-sm text-nh-strong outline-none placeholder:text-nh-muted/70 focus:border-nh-primary-bright focus:ring-1 focus:ring-nh-primary-bright"
          />
        </form>
        <Selector
          etiqueta="Estado"
          className="[&_label]:sr-only"
          opciones={[
            { valor: 'ABIERTAS', etiqueta: 'Esperan cobro' },
            { valor: 'COBRADA', etiqueta: 'Cobradas' },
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
      </div>

      {lista.error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{lista.error}</Alerta>}

      <Card
        icono={<ReceiptText size={20} strokeWidth={1.75} />}
        titulo="Tickets"
        descripcion={lista.datos ? `${lista.datos.total} ${lista.datos.total === 1 ? 'preventa' : 'preventas'}` : undefined}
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
        {lista.datos && filas.length === 0 && <p className="py-10 text-center text-[13px] text-nh-muted">No hay preventas con este filtro.</p>}
        {filas.length > 0 && (
          <div className={cn('-mx-4 overflow-x-auto', lista.cargando && 'opacity-70')}>
            <table className="w-full min-w-820px text-left text-[12px] tabular-nums">
              <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                <tr>
                  <th scope="col" className={th}>Ticket</th>
                  <th scope="col" className={th}>Cliente</th>
                  <th scope="col" className={th}>Vendedor</th>
                  <th scope="col" className={th}>Creada</th>
                  <th scope="col" className={cn(th, 'text-right')}>Total</th>
                  <th scope="col" className={th}>Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-nh-border">
                {filas.map((x) => (
                  <tr key={x.id} onClick={() => router.push(`/ventas/preventas/${x.id}`)} className="cursor-pointer text-nh-text hover:bg-white/0.03">
                    <td className={td}>
                      <Link href={`/ventas/preventas/${x.id}`} onClick={(e) => e.stopPropagation()} className="font-mono font-semibold text-nh-strong hover:underline">
                        {x.codigoTicket}
                      </Link>
                      <span className="block text-[11px] text-nh-muted">
                        {x.lineas} {x.lineas === 1 ? 'producto' : 'productos'}
                        {x.cotizacion ? ` · ${x.cotizacion.numero}` : ''}
                      </span>
                    </td>
                    <td className={cn(td, 'max-w-280px')}>
                      <span className="block truncate font-medium text-nh-strong">{x.cliente?.razonSocial ?? 'Consumidor final'}</span>
                      {x.cliente && <span className="block truncate font-mono text-[11px] text-nh-muted">{x.cliente.identificacion}</span>}
                    </td>
                    <td className={cn(td, 'text-[11px]')}>{x.vendedor.nombre}</td>
                    <td className={cn(td, 'whitespace-nowrap text-[11px]')}>
                      <span className="font-mono">{formatoFechaHora(x.creadoEn)}</span>
                      {x.estado === 'ABIERTA' && <span className="block text-nh-muted">{vencimientoTicket(x.expiraEn)}</span>}
                    </td>
                    <td className={cn(td, 'whitespace-nowrap text-right font-mono font-semibold text-nh-strong')}>{formatoPesos(x.total)}</td>
                    <td className={td}>
                      <Badge tono={ESTADOS_PREVENTA[x.estado].tono}>{ESTADOS_PREVENTA[x.estado].etiqueta}</Badge>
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