'use client';

import { useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { AlertTriangle, CheckCircle2, Clock, FileSignature, PackageCheck, Scale, Warehouse } from 'lucide-react';
import { AntiguedadCustodia, ConciliacionCustodia, EstadoCustodia, ListaBodegas, type ValeEmitido } from '@nohemi/contracts';
import { Alerta, Badge, Boton, Card, Casilla, KpiRow, Selector, cn } from '@nohemi/ui';
import { Migas } from '@/components/comun/Migas';
import { SelectorCliente } from '@/components/ventas/clientes/SelectorCliente';
import { useRecurso } from '@/hooks/useRecurso';
import { formatoCantidad } from '@/lib/catalogo';
import { formatoFechaHora, formatoFechaSimple } from '@/lib/inventario';
import { useSesion } from '@/lib/sesion/SesionProvider';
import { DialogoVale } from './DialogoVale';

const th = 'px-2 py-2 font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-middle first:pl-4 last:pr-4';
type Pestana = 'cliente' | 'antiguedad' | 'conciliacion';
const PESTANAS: readonly { id: Pestana; titulo: string }[] = [
  { id: 'cliente', titulo: 'Por cliente' },
  { id: 'antiguedad', titulo: 'Antigüedad' },
  { id: 'conciliacion', titulo: 'Conciliación' },
];

/**
 * RF-15 · Material facturado en custodia: estado de cuenta por cliente con sus vales de retiro,
 * antigüedad contra la política de almacenamiento y conciliación del inventario.
 */
export function PanelCustodia() {
  const router = useRouter();
  const ruta = usePathname();
  const params = useSearchParams();
  const pestana: Pestana = (['antiguedad', 'conciliacion'] as const).find((x) => x === params.get('vista')) ?? 'cliente';
  const clienteId = params.get('cliente');

  const ir = (cambios: Record<string, string | null>) => {
    const p = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(cambios)) {
      if (v === null) p.delete(k);
      else p.set(k, v);
    }
    router.replace(`${ruta}?${p.toString()}`);
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Ventas y POS', href: '/ventas' }, { titulo: 'Custodia' }]} />
      <header>
        <h1 className="text-xl font-semibold text-nh-strong">Material en custodia</h1>
        <p className="mt-0.5 text-[13px] text-nh-muted">
          Lo facturado que el cliente aún no retira. Sigue siendo suyo: no se vende ni se traslada, y sale con vale de retiro por portería (RF-15).
        </p>
      </header>
      <div role="tablist" aria-label="Vistas de custodia" className="flex gap-1 border-b border-nh-border">
        {PESTANAS.map((p) => (
          <button
            key={p.id}
            type="button"
            role="tab"
            aria-selected={pestana === p.id}
            onClick={() => ir({ vista: p.id === 'cliente' ? null : p.id })}
            className={cn(
              '-mb-px border-b-2 px-3 py-2 text-[13px] font-medium',
              pestana === p.id ? 'border-nh-primary-bright text-nh-strong' : 'border-transparent text-nh-muted hover:text-nh-text',
            )}
          >
            {p.titulo}
          </button>
        ))}
      </div>
      {pestana === 'cliente' && <PorCliente clienteId={clienteId} onCliente={(id) => ir({ cliente: id })} />}
      {pestana === 'antiguedad' && <Antiguedad onCliente={(id) => ir({ vista: null, cliente: id })} />}
      {pestana === 'conciliacion' && <Conciliacion />}
    </div>
  );
}

function PorCliente({ clienteId, onCliente }: { clienteId: string | null; onCliente: (id: string) => void }) {
  const { tienePermiso } = useSesion();
  const estado = useRecurso(clienteId ? `/entregas/custodia/clientes/${clienteId}` : null, EstadoCustodia);
  const [vale, setVale] = useState<string | null>(null);
  const [emitido, setEmitido] = useState<ValeEmitido | null>(null);
  const puedeVale = tienePermiso('despachos:crear') || tienePermiso('facturacion:crear');
  const e = estado.datos;
  const factura = e?.facturas.find((f) => f.id === vale);
  const pendientes = (e?.facturas ?? []).flatMap((f) => f.lineas).filter((l) => Number(l.pendiente) > 0).length;

  return (
    <div className="space-y-4">
      <SelectorCliente etiqueta="Cliente" valor={null} onCambio={(c) => c && (setEmitido(null), onCliente(c.id))} placeholder="Busque el cliente por nombre o NIT…" />
      {estado.error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{estado.error}</Alerta>}
      {emitido && (
        <Alerta tono="exito" icono={<CheckCircle2 size={15} />}>
          Vale{' '}
          <a href={`/imprimir/vale/${emitido.id}`} target="_blank" rel="noreferrer" className="font-mono font-semibold underline">
            {emitido.numero}
          </a>{' '}
          emitido: la orden {emitido.alistamiento.numero} ya está en la fila de {emitido.alistamiento.bodega}.
        </Alerta>
      )}
      {e && (
        <>
          <div className="flex flex-wrap items-end gap-6 rounded-md border border-nh-border bg-nh-surface px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-semibold text-nh-strong">{e.cliente.razonSocial}</p>
              <p className="font-mono text-[12px] text-nh-muted">{e.cliente.identificacion}</p>
              <p className="mt-1 text-[12px] text-nh-muted">
                Autorizados para retirar: {e.autorizados.length ? e.autorizados.map((a) => a.nombre).join(', ') : 'ninguno'}
              </p>
            </div>
            <KpiRow
              items={[
                { etiqueta: 'Facturas', valor: String(e.facturas.length) },
                { etiqueta: 'Productos pendientes', valor: String(pendientes) },
                { etiqueta: `Más de ${e.diasAlerta} días`, valor: String(e.facturas.filter((f) => f.alerta).length), tono: e.facturas.some((f) => f.alerta) ? 'peligro' : 'neutro' },
              ]}
            />
          </div>
          {e.facturas.length === 0 && <Card icono={<PackageCheck size={20} strokeWidth={1.75} />} titulo="Sin material en custodia" descripcion="El cliente ya retiró todo lo facturado." />}
          {e.facturas.map((f) => {
            const conPendiente = f.lineas.some((l) => Number(l.pendiente) > 0);
            return (
              <Card
                key={f.id}
                icono={<Warehouse size={20} strokeWidth={1.75} />}
                titulo={
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-mono">{f.documento}</span>
                    <Badge tono={f.alerta ? 'peligro' : 'neutro'}>
                      <Clock size={11} className="mr-1 inline" aria-hidden />
                      {f.dias} {f.dias === 1 ? 'día' : 'días'}
                    </Badge>
                  </span>
                }
                descripcion={`Facturada el ${formatoFechaHora(f.fechaEmision)}${f.alerta ? ` · supera la política de ${e.diasAlerta} días` : ''}`}
                extra={
                  puedeVale && (
                    <Boton variante="secundario" icono={<FileSignature size={14} />} disabled={!conPendiente} onClick={() => (setVale(f.id), setEmitido(null))}>
                      Vale de retiro
                    </Boton>
                  )
                }
              >
                <div className="-mx-4 overflow-x-auto">
                  <table className="w-full min-w-760px text-left text-[12px] tabular-nums">
                    <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                      <tr>
                        <th scope="col" className={th}>Producto</th>
                        <th scope="col" className={th}>Bodega</th>
                        <th scope="col" className={cn(th, 'text-right')}>Facturado</th>
                        <th scope="col" className={cn(th, 'text-right')}>Entregado</th>
                        <th scope="col" className={cn(th, 'text-right')}>En proceso</th>
                        <th scope="col" className={cn(th, 'text-right')}>Por retirar</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-nh-border">
                      {f.lineas.map((l) => (
                        <tr key={l.facturaLineaId} className="text-nh-text">
                          <td className={cn(td, 'max-w-300px')}>
                            <span className="block truncate font-medium text-nh-strong">{l.nombre}</span>
                            <span className="font-mono text-[11px] text-nh-muted">{l.sku}</span>
                          </td>
                          <td className={cn(td, 'text-[11px]')}>{l.bodega.nombre}</td>
                          <td className={cn(td, 'text-right font-mono')}>{formatoCantidad(l.facturada)}</td>
                          <td className={cn(td, 'text-right font-mono')}>{formatoCantidad(l.entregada)}</td>
                          <td className={cn(td, 'text-right font-mono', Number(l.enProceso) > 0 ? 'text-nh-primary-bright' : 'text-nh-muted')}>{formatoCantidad(l.enProceso)}</td>
                          <td className={cn(td, 'whitespace-nowrap text-right font-mono font-semibold text-nh-strong')}>
                            {formatoCantidad(l.pendiente)} <span className="font-normal text-nh-muted">{l.unidad}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {f.vales.length > 0 && (
                  <p className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-nh-muted">
                    Vales:
                    {f.vales.map((v) => (
                      <a key={v.id} href={`/imprimir/vale/${v.id}`} target="_blank" rel="noreferrer" className="hover:text-nh-strong hover:underline">
                        <span className="font-mono">{v.numero}</span> · {v.persona} · {formatoFechaSimple(v.creadoEn)}
                      </a>
                    ))}
                  </p>
                )}
              </Card>
            );
          })}
        </>
      )}
      {e && factura && (
        <DialogoVale
          estado={e}
          factura={factura}
          onCerrar={() => setVale(null)}
          onEmitido={(v) => {
            setVale(null);
            setEmitido(v);
            window.open(`/imprimir/vale/${v.id}`, '_blank', 'noopener');
            void estado.recargar();
          }}
        />
      )}
    </div>
  );
}

function Antiguedad({ onCliente }: { onCliente: (id: string) => void }) {
  const r = useRecurso('/entregas/custodia/antiguedad', AntiguedadCustodia);
  const [soloAlerta, setSoloAlerta] = useState(false);
  const filas = (r.datos?.elementos ?? []).filter((x) => !soloAlerta || x.alerta);
  const enAlerta = (r.datos?.elementos ?? []).filter((x) => x.alerta).length;
  return (
    <Card
      icono={<Clock size={20} strokeWidth={1.75} />}
      titulo="Antigüedad de la custodia"
      descripcion={r.datos ? `Política de almacenamiento: ${r.datos.diasAlerta} días. ${enAlerta} ${enAlerta === 1 ? 'factura la supera' : 'facturas la superan'}.` : undefined}
      extra={<Casilla etiqueta="Solo en alerta" checked={soloAlerta} onChange={(e) => setSoloAlerta(e.target.checked)} />}
    >
      {r.error && <Alerta tono="peligro">{r.error}</Alerta>}
      {r.datos && filas.length === 0 && <p className="py-8 text-center text-[13px] text-nh-muted">No hay material en custodia{soloAlerta ? ' en alerta' : ''}.</p>}
      {filas.length > 0 && (
        <div className="-mx-4 overflow-x-auto">
          <table className="w-full min-w-720px text-left text-[12px] tabular-nums">
            <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
              <tr>
                <th scope="col" className={th}>Cliente</th>
                <th scope="col" className={th}>Factura</th>
                <th scope="col" className={cn(th, 'text-right')}>Productos</th>
                <th scope="col" className={cn(th, 'text-right')}>Unidades</th>
                <th scope="col" className={cn(th, 'text-right')}>Días</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-nh-border">
              {filas.map((x) => (
                <tr key={x.factura.id} onClick={() => onCliente(x.cliente.id)} className="cursor-pointer text-nh-text hover:bg-white/0.03">
                  <td className={cn(td, 'max-w-[320px] truncate font-medium text-nh-strong')}>{x.cliente.razonSocial}</td>
                  <td className={td}>
                    <span className="font-mono">{x.factura.documento}</span>
                    <span className="block text-[11px] text-nh-muted">{formatoFechaSimple(x.factura.fechaEmision)}</span>
                  </td>
                  <td className={cn(td, 'text-right font-mono')}>{x.lineas}</td>
                  <td className={cn(td, 'text-right font-mono')}>{formatoCantidad(x.unidades)}</td>
                  <td className={cn(td, 'text-right')}>
                    <Badge tono={x.alerta ? 'peligro' : 'neutro'}>{x.dias}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function Conciliacion() {
  const { tienePermiso } = useSesion();
  const bodegas = useRecurso(tienePermiso('catalogo:leer') ? '/inventario/bodegas' : null, ListaBodegas);
  const [bodegaId, setBodegaId] = useState('');
  const [soloDescuadres, setSoloDescuadres] = useState(false);
  const p = new URLSearchParams({ soloDescuadres: String(soloDescuadres) });
  if (bodegaId) p.set('bodegaId', bodegaId);
  const r = useRecurso(`/entregas/custodia/conciliacion?${p.toString()}`, ConciliacionCustodia);
  const filas = r.datos?.filas ?? [];
  return (
    <Card
      icono={<Scale size={20} strokeWidth={1.75} />}
      titulo="Conciliación de inventario"
      descripcion="Físico = disponible + reservado + custodia, y la custodia del saldo = lo pendiente por facturas."
      extra={
        <div className="flex items-center gap-3">
          <Selector
            etiqueta="Bodega"
            className="w-56 [&_label]:sr-only"
            vacia="Todas las bodegas"
            opciones={(bodegas.datos ?? []).filter((b) => !b.esVirtual).map((b) => ({ valor: b.id, etiqueta: `${b.nombre} · ${b.sucursal}` }))}
            value={bodegaId}
            onChange={(e) => setBodegaId(e.target.value)}
          />
          <Casilla etiqueta="Solo descuadres" checked={soloDescuadres} onChange={(e) => setSoloDescuadres(e.target.checked)} />
        </div>
      }
    >
      {r.error && <Alerta tono="peligro">{r.error}</Alerta>}
      {r.datos && (
        <KpiRow
          className="mb-4"
          items={[
            { etiqueta: 'Productos con custodia', valor: String(r.datos.productos) },
            { etiqueta: 'Descuadres', valor: String(r.datos.descuadres), tono: r.datos.descuadres ? 'peligro' : 'exito' },
          ]}
        />
      )}
      {r.datos && filas.length === 0 && <p className="py-8 text-center text-[13px] text-nh-muted">{soloDescuadres ? 'Todo cuadra.' : 'No hay productos con custodia.'}</p>}
      {filas.length > 0 && (
        <div className="-mx-4 overflow-x-auto">
          <table className="w-full min-w-900px text-left text-[12px] tabular-nums">
            <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
              <tr>
                <th scope="col" className={th}>Producto</th>
                <th scope="col" className={th}>Bodega</th>
                <th scope="col" className={cn(th, 'text-right')}>Físico</th>
                <th scope="col" className={cn(th, 'text-right')}>Disponible</th>
                <th scope="col" className={cn(th, 'text-right')}>Reservado</th>
                <th scope="col" className={cn(th, 'text-right')}>Custodia</th>
                <th scope="col" className={cn(th, 'text-right')}>Por facturas</th>
                <th scope="col" className={cn(th, 'text-right')}>Diferencia</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-nh-border">
              {filas.map((x) => (
                <tr key={`${x.producto.id}-${x.bodega.id}`} className={cn('text-nh-text', !x.cuadra && 'bg-nh-danger/0.06')}>
                  <td className={cn(td, 'max-w-280px')}>
                    <span className="block truncate font-medium text-nh-strong">{x.producto.nombre}</span>
                    <span className="font-mono text-[11px] text-nh-muted">{x.producto.sku}</span>
                  </td>
                  <td className={cn(td, 'text-[11px]')}>{x.bodega.nombre}</td>
                  <td className={cn(td, 'text-right font-mono')}>{formatoCantidad(x.fisico)}</td>
                  <td className={cn(td, 'text-right font-mono')}>{formatoCantidad(x.disponible)}</td>
                  <td className={cn(td, 'text-right font-mono')}>{formatoCantidad(x.reservado)}</td>
                  <td className={cn(td, 'text-right font-mono font-semibold text-nh-strong')}>{formatoCantidad(x.custodia)}</td>
                  <td className={cn(td, 'text-right font-mono')}>{formatoCantidad(x.custodiaDocumentos)}</td>
                  <td className={cn(td, 'text-right')}>
                    {x.cuadra ? <CheckCircle2 size={14} className="ml-auto text-nh-success" aria-label="Cuadra" /> : <span className="font-mono font-semibold text-nh-danger">{Number(x.diferencia) === 0 ? 'Físico ≠ suma' : formatoCantidad(x.diferencia)}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}