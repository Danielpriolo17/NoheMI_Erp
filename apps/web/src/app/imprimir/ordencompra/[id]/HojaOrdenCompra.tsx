'use client';

import { ArrowLeft, Printer } from 'lucide-react';
import { OcDetalle } from '@nohemi/contracts';
import { useRecurso } from '@/hooks/useRecurso';
import { formatoCantidad } from '@/lib/catalogo';
import { fechaOc } from '@/lib/compras';
import { formatoPesos } from '@/lib/formato';
import { formatoCantidadInv, formatoCosto, formatoFechaHora } from '@/lib/inventario';

/** RF-08 · Orden de compra para el proveedor, en papel blanco tamaño carta. */
export function HojaOrdenCompra({ id }: { id: string }) {
  const oc = useRecurso(`/compras/ordenes/${id}`, OcDetalle);
  const volver = `/inventario/compras/${id}`;

  if (oc.error || (oc.datos && (oc.datos.ciega || oc.datos.total === undefined))) {
    return (
      <main className="mx-auto max-w-md p-10 text-center text-sm text-nh-text">
        <p>{oc.error ?? 'Su rol no puede imprimir órdenes de compra con valores.'}</p>
        <a href={volver} className="mt-3 inline-block text-nh-primary-bright hover:underline">
          Volver a la orden
        </a>
      </main>
    );
  }
  if (!oc.datos) return null;
  const o = oc.datos;
  const borrador = o.estado === 'BORRADOR';
  const anulada = o.estado === 'ANULADA';
  const dato = 'text-[8.5pt] uppercase tracking-wider text-neutral-500';

  return (
    <>
      <style>{'@page { size: letter; margin: 14mm 12mm; }'}</style>
      <header className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-nh-border bg-nh-surface px-4 py-2 text-[13px] text-nh-text print:hidden">
        <a href={volver} className="inline-flex items-center gap-1.5 text-nh-muted hover:text-nh-strong">
          <ArrowLeft size={15} /> Volver
        </a>
        <span className="font-semibold text-nh-strong">Orden de compra</span>
        <span className="font-mono text-nh-muted">{o.numero}</span>
        {borrador && <span className="text-nh-warning">Borrador: no la envíe al proveedor hasta que esté aprobada</span>}
        <button
          type="button"
          onClick={() => window.print()}
          className="ml-auto inline-flex h-8 items-center gap-2 rounded-md bg-nh-primary px-3 font-medium text-white hover:bg-nh-primary-bright"
        >
          <Printer size={15} /> Imprimir
        </button>
      </header>

      <div className="bg-neutral-500/30 py-6 print:bg-transparent print:py-0">
        <article className="relative mx-auto w-[216mm] max-w-full bg-white px-[12mm] py-[14mm] text-[10pt] leading-snug text-neutral-900 shadow-xl print:w-auto print:p-0 print:shadow-none [font-variant-numeric:tabular-nums]">
          {(borrador || anulada) && (
            <p
              aria-hidden
              className="pointer-events-none absolute inset-0 flex select-none items-center justify-center text-[72pt] font-black uppercase tracking-widest text-neutral-900/[0.07] transform:rotate(-24deg)"
            >
              {borrador ? 'Borrador' : 'Anulada'}
            </p>
          )}
          <header className="flex items-start justify-between gap-6 border-b-2 border-neutral-900 pb-3">
            <div>
              <p className="text-[15pt] font-bold tracking-tight">NoheMI · Ferretería y materiales</p>
              <p className="text-[9pt] text-neutral-600">
                {o.bodega.sucursal}
                {o.bodega.direccion ? ` · ${o.bodega.direccion}` : ''}
                {o.bodega.ciudad ? ` · ${o.bodega.ciudad}` : ''}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[9pt] uppercase tracking-wider text-neutral-600">Orden de compra</p>
              <p className="font-mono text-[15pt] font-bold">{o.numero}</p>
              <p className="font-mono text-[9pt]">Fecha {fechaOc(o.fecha)}</p>
            </div>
          </header>

          <section className="mt-4 grid grid-cols-2 gap-6 text-[9.5pt]">
            <div className="rounded border border-neutral-300 p-3">
              <p className={dato}>Proveedor</p>
              <p className="font-semibold">{o.proveedor.razonSocial}</p>
              <p className="font-mono">NIT {o.proveedor.identificacion}</p>
              {o.proveedor.direccion && <p>{[o.proveedor.direccion, o.proveedor.ciudad].filter(Boolean).join(', ')}</p>}
              {(o.proveedor.telefono || o.proveedor.email) && <p>{[o.proveedor.telefono, o.proveedor.email].filter(Boolean).join(' · ')}</p>}
            </div>
            <div className="rounded border border-neutral-300 p-3">
              <p className={dato}>Entregar en</p>
              <p className="font-semibold">
                {o.bodega.sucursal} · {o.bodega.nombre} ({o.bodega.codigo})
              </p>
              {o.bodega.direccion && <p>{[o.bodega.direccion, o.bodega.ciudad].filter(Boolean).join(', ')}</p>}
              <p className="mt-1">
                Entrega esperada: <span className="font-mono font-semibold">{fechaOc(o.fechaEsperada)}</span>
              </p>
              <p>Condición de pago: {o.proveedor.plazoDias > 0 ? `crédito a ${o.proveedor.plazoDias} días` : 'de contado'}</p>
            </div>
          </section>

          <table className="mt-5 w-full border-collapse text-[9pt]">
            <thead>
              <tr className="border-y border-neutral-900 text-left text-[7.5pt] uppercase tracking-wider">
                <th className="py-1 pr-2 font-semibold">#</th>
                <th className="py-1 pr-2 font-semibold">Producto</th>
                <th className="py-1 pr-2 text-right font-semibold">Cantidad</th>
                <th className="py-1 pr-2 text-right font-semibold">Costo unit.</th>
                <th className="py-1 pr-2 text-right font-semibold">Desc.</th>
                <th className="py-1 pr-2 text-right font-semibold">IVA</th>
                <th className="py-1 text-right font-semibold">Subtotal</th>
              </tr>
            </thead>
            <tbody>
              {o.lineasDetalle.map((l, i) => (
                <tr key={l.id} className="border-b border-neutral-300 align-top break-inside:avoid">
                  <td className="py-1 pr-2 font-mono text-neutral-500">{i + 1}</td>
                  <td className="py-1 pr-2">
                    <span className="font-semibold">{l.producto.nombre}</span>
                    <span className="block font-mono text-[8pt] text-neutral-600">
                      SKU {l.producto.sku}
                      {l.producto.referenciaProveedor ? ` · Ref. ${l.producto.referenciaProveedor}` : ''}
                      {l.producto.controlaSerie ? ' · con número de serie' : ''}
                    </span>
                  </td>
                  <td className="whitespace-nowrap py-1 pr-2 text-right font-mono">
                    {formatoCantidadInv(l.cantidad ?? 0)} {l.presentacion.codigo}
                    {Number(l.presentacion.factor) !== 1 && (
                      <span className="block text-[8pt] text-neutral-600">
                        × {formatoCantidad(l.presentacion.factor)} {l.producto.unidadBase}
                      </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap py-1 pr-2 text-right font-mono">{formatoCosto(l.costoUnitario ?? 0)}</td>
                  <td className="whitespace-nowrap py-1 pr-2 text-right font-mono">{Number(l.descuentoPct ?? 0) > 0 ? `${formatoCantidad(l.descuentoPct ?? 0)} %` : '—'}</td>
                  <td className="whitespace-nowrap py-1 pr-2 text-right font-mono">{l.impuesto ? `${formatoCantidad(l.impuesto.tarifaPct)} %` : 'Excl.'}</td>
                  <td className="whitespace-nowrap py-1 text-right font-mono">{formatoPesos(l.subtotal ?? 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <section className="mt-3 flex justify-end break-inside:avoid">
            <dl className="w-64 text-[9.5pt]">
              <div className="flex justify-between py-0.5">
                <dt>Subtotal</dt>
                <dd className="font-mono">{formatoPesos(o.subtotal ?? 0)}</dd>
              </div>
              <div className="flex justify-between py-0.5">
                <dt>IVA</dt>
                <dd className="font-mono">{formatoPesos(o.impuestos ?? 0)}</dd>
              </div>
              <div className="flex justify-between border-t-2 border-neutral-900 py-1 text-[11pt] font-bold">
                <dt>Total</dt>
                <dd className="font-mono">{formatoPesos(o.total ?? 0)}</dd>
              </div>
            </dl>
          </section>

          {o.observaciones && (
            <section className="mt-4 rounded border border-neutral-300 p-3 text-[9pt] break-inside:avoid">
              <p className={dato}>Observaciones</p>
              <p className="whitespace-pre-line">{o.observaciones}</p>
            </section>
          )}

          <footer className="mt-10 grid grid-cols-2 gap-10 text-[8.5pt] text-neutral-600 break-inside:avoid">
            <div>
              <p>Facture citando el número {o.numero}. La mercancía se recibe por conteo físico en bodega; faltantes, sobrantes o averías se registran en acta.</p>
              <p className="mt-1">
                Elaboró: {o.creadaPor}
                {o.aprobadaPor ? ` · Aprobó: ${o.aprobadaPor} (${o.aprobadaEn ? formatoFechaHora(o.aprobadaEn) : ''})` : ''}
              </p>
            </div>
            <div className="self-end text-center">
              <div className="mb-1 border-b border-neutral-900 pt-10" />
              Firma autorizada
            </div>
          </footer>
        </article>
      </div>
    </>
  );
}