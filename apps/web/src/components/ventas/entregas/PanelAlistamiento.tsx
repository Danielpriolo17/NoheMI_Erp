'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Boxes, RefreshCw, Search } from 'lucide-react';
import { ListaAlistamiento, ListaBodegas } from '@nohemi/contracts';
import { Alerta, Badge, Boton, Card, Selector, cn } from '@nohemi/ui';
import { Migas } from '@/components/comun/Migas';
import { useDiferido } from '@/hooks/useDiferido';
import { useRecurso } from '@/hooks/useRecurso';
import { ESTADOS_ALISTAMIENTO, MODALIDADES, hace } from '@/lib/entregas';
import { formatoFechaHora } from '@/lib/inventario';
import { useSesion } from '@/lib/sesion/SesionProvider';

const th = 'px-2 py-2 font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-middle first:pl-4 last:pr-4';
type Filtro = 'ABIERTAS' | 'TERMINADAS' | 'ANULADA';

/**
 * RF-14 / RF-15 · Fila de bodega: órdenes de alistamiento que generan el cobro y los vales de
 * retiro. Las más antiguas primero; el bodeguero abre una, la toma y la alista.
 */
export function PanelAlistamiento() {
  const router = useRouter();
  const { tienePermiso } = useSesion();
  const [estado, setEstado] = useState<Filtro>('ABIERTAS');
  const [bodegaId, setBodegaId] = useState('');
  const [q, setQ] = useState('');
  const qDiferido = useDiferido(q.trim());
  const p = new URLSearchParams({ estado });
  if (bodegaId) p.set('bodegaId', bodegaId);
  if (qDiferido) p.set('q', qDiferido);
  const lista = useRecurso(`/entregas/alistamiento?${p.toString()}`, ListaAlistamiento);
  const bodegas = useRecurso(tienePermiso('catalogo:leer') ? '/inventario/bodegas' : null, ListaBodegas);
  const filas = lista.datos?.elementos ?? [];

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Ventas y POS', href: '/ventas' }, { titulo: 'Alistamiento' }]} />
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold text-nh-strong">Alistamiento en bodega</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">
            Lo vendido espera en custodia hasta que se aliste y salga por portería. Si algo no aparece, repórtelo: el producto se bloquea y se cuenta (CB-02).
          </p>
        </div>
        <Boton variante="secundario" icono={<RefreshCw size={14} />} cargando={lista.cargando} onClick={() => void lista.recargar()}>
          Actualizar
        </Boton>
      </header>

      <div className="grid gap-3 md:grid-cols-[1fr_200px_220px]">
        <div className="relative">
          <label htmlFor="buscar-alistamiento" className="sr-only">
            Buscar orden
          </label>
          <Search size={16} className="pointer-events-none absolute inset-y-0 left-3 my-auto text-nh-muted" aria-hidden />
          <input
            id="buscar-alistamiento"
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Orden, vale, factura o cliente…"
            autoComplete="off"
            className="h-10 w-full rounded-md border border-nh-border bg-nh-canvas pl-9 pr-3 text-sm text-nh-strong outline-none placeholder:text-nh-muted/70 focus:border-nh-primary-bright focus:ring-1 focus:ring-nh-primary-bright"
          />
        </div>
        <Selector
          etiqueta="Estado"
          className="[&_label]:sr-only"
          opciones={[
            { valor: 'ABIERTAS', etiqueta: 'Por alistar y alistando' },
            { valor: 'TERMINADAS', etiqueta: 'Terminadas' },
            { valor: 'ANULADA', etiqueta: 'Anuladas' },
          ]}
          value={estado}
          onChange={(e) => setEstado(e.target.value as Filtro)}
        />
        <Selector
          etiqueta="Bodega"
          className="[&_label]:sr-only"
          vacia="Todas las bodegas"
          opciones={(bodegas.datos ?? []).filter((b) => !b.esVirtual).map((b) => ({ valor: b.id, etiqueta: `${b.nombre} · ${b.sucursal}` }))}
          value={bodegaId}
          onChange={(e) => setBodegaId(e.target.value)}
        />
      </div>

      {lista.error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{lista.error}</Alerta>}

      <Card icono={<Boxes size={20} strokeWidth={1.75} />} titulo="Órdenes" descripcion={lista.datos ? `${lista.datos.total} ${lista.datos.total === 1 ? 'orden' : 'órdenes'}` : undefined}>
        {lista.datos && filas.length === 0 && <p className="py-10 text-center text-[13px] text-nh-muted">No hay órdenes con este filtro.</p>}
        {filas.length > 0 && (
          <div className={cn('-mx-4 overflow-x-auto', lista.cargando && 'opacity-70')}>
            <table className="w-full min-w-860px text-left text-[12px] tabular-nums">
              <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                <tr>
                  <th scope="col" className={th}>Orden</th>
                  <th scope="col" className={th}>Cliente</th>
                  <th scope="col" className={th}>Bodega</th>
                  <th scope="col" className={th}>Entrega</th>
                  <th scope="col" className={th}>Creada</th>
                  <th scope="col" className={th}>Bodeguero</th>
                  <th scope="col" className={th}>Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-nh-border">
                {filas.map((o) => (
                  <tr key={o.id} onClick={() => router.push(`/ventas/alistamiento/${o.id}`)} className="cursor-pointer text-nh-text hover:bg-white/0.03">
                    <td className={td}>
                      <Link href={`/ventas/alistamiento/${o.id}`} onClick={(e) => e.stopPropagation()} className="font-mono font-semibold text-nh-strong hover:underline">
                        {o.numero}
                      </Link>
                      <span className="block font-mono text-[11px] text-nh-muted">
                        {o.factura.documento}
                        {o.vale ? ` · ${o.vale}` : ''}
                      </span>
                    </td>
                    <td className={cn(td, 'max-w-260px')}>
                      <span className="block truncate font-medium text-nh-strong">{o.cliente}</span>
                      <span className="text-[11px] text-nh-muted">
                        {o.lineas} {o.lineas === 1 ? 'producto' : 'productos'}
                      </span>
                    </td>
                    <td className={cn(td, 'text-[11px]')}>{o.bodega.nombre}</td>
                    <td className={td}>
                      <Badge tono={o.origen === 'VALE' ? 'alerta' : o.modalidad === 'DOMICILIO' ? 'primario' : 'neutro'}>{o.origen === 'VALE' ? 'Vale de retiro' : MODALIDADES[o.modalidad]}</Badge>
                    </td>
                    <td className={cn(td, 'whitespace-nowrap text-[11px]')}>
                      <span className="font-mono">{formatoFechaHora(o.creadoEn)}</span>
                      {(o.estado === 'PENDIENTE' || o.estado === 'EN_ALISTAMIENTO') && <span className="block text-nh-muted">{hace(o.creadoEn)}</span>}
                    </td>
                    <td className={cn(td, 'text-[11px]')}>{o.asignadoA ?? <span className="text-nh-muted">Sin tomar</span>}</td>
                    <td className={td}>
                      <Badge tono={ESTADOS_ALISTAMIENTO[o.estado].tono}>{ESTADOS_ALISTAMIENTO[o.estado].etiqueta}</Badge>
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