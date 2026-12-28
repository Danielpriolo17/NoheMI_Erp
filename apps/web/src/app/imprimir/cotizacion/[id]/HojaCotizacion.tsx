'use client';

import { ArrowLeft, Printer } from 'lucide-react';
import { CotizacionDetalle } from '@nohemi/contracts';
import { useRecurso } from '@/hooks/useRecurso';
import { api } from '@/lib/api';
import { formatoCantidad, formatoPorcentaje } from '@/lib/catalogo';
import { fechaCotizacion } from '@/lib/cotizaciones';
import { formatoPesos } from '@/lib/formato';

/**
 * RF-13 · Cotización formal para el cliente, en papel blanco tamaño carta. «Imprimir» permite
 * también guardarla como PDF desde el navegador.
 */
export function HojaCotizacion({ id }: { id: string }) {
  const cot = useRecurso(`/ventas/cotizaciones/${id}`, CotizacionDetalle);
  const volver = `/ventas/cotizaciones/${id}`;

  if (cot.error) {
    return (
      <main className="mx-auto max-w-md p-10 text-center text-sm text-nh-text">
        <p>{cot.error}</p>
        <a href={volver} className="mt-3 inline-block text-nh-primary-bright hover:underline">
          Volver a la cotización
        </a>
      </main>
    );
  }
  if (!cot.datos) return null;
  const c = cot.datos;
  const marca = c.estado === 'BORRADOR' ? 'Borrador' : c.estado === 'ANULADA' ? 'Anulada' : c.estado === 'VENCIDA' ? 'Vencida' : null;
  const dato = 'text-[8.5pt] uppercase tracking-wider text-neutral-500';

  const imprimir = () => {
    window.print();
    // Deja constancia de que se entregó impresa (o en PDF)
    if (c.permisos.enviar) void api(`/ventas/cotizaciones/${c.id}/envios`, { metodo: 'POST', cuerpo: { canal: 'IMPRESA', destino: null } }).catch(() => undefined);
  };

  return (
    <>
      <style>{'@page { size: letter; margin: 14mm 12mm; }'}</style>
      <header className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-nh-border bg-nh-surface px-4 py-2 text-[13px] text-nh-text print:hidden">
        <a href={volver} className="inline-flex items-center gap-1.5 text-nh-muted hover:text-nh-strong">
          <ArrowLeft size={15} /> Volver
        </a>
        <span className="font-semibold text-nh-strong">Cotización</span>
        <span className="font-mono text-nh-muted">{c.numero}</span>
        {marca && <span className="text-nh-warning">{marca}: no la entregue como oferta vigente</span>}
        <button
          type="button"
          onClick={imprimir}
          className="ml-auto inline-flex h-8 items-center gap-2 rounded-md bg-nh-primary px-3 font-medium text-white hover:bg-nh-primary-bright"
        >
          <Printer size={15} /> Imprimir o guardar PDF
        </button>
      </header>

      <div className="bg-neutral-500/30 py-6 print:bg-transparent print:py-0">
        <article className="relative mx-auto w-[216mm] max-w-full bg-white px-[12mm] py-[14mm] text-[10pt] leading-snug text-neutral-900 shadow-xl print:w-auto print:p-0 print:shadow-none [font-variant-numeric:tabular-nums]">
          {marca && (
            <p
              aria-hidden
              className="pointer-events-none absolute inset-0 flex select-none items-center justify-center text-[72pt] font-black uppercase tracking-widest text-neutral-900/[0.07] transform:rotate(-24deg)"
            >
              {marca}
            </p>
          )}
          <header className="flex items-start justify-between gap-6 border-b-2 border-neutral-900 pb-3">
            <div>
              <p className="text-[15pt] font-bold tracking-tight">NoheMI · Ferretería y materiales</p>
              <p className="text-[9pt] text-neutral-600">
                {c.sucursal.nombre}
                {c.sucursal.direccion ? ` · ${c.sucursal.direccion}` : ''}
                {c.sucursal.ciudad ? ` · ${c.sucursal.ciudad}` : ''}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[9pt] uppercase tracking-wider text-neutral-600">Cotización</p>
              <p className="font-mono text-[15pt] font-bold">{c.numero}</p>
              <p className="font-mono text-[9pt]">Fecha {fechaCotizacion(c.emitidaEn ?? c.creadoEn)}</p>
              <p className="font-mono text-[9pt] font-semibold">Válida hasta {fechaCotizacion(c.vigenteHasta)}</p>
            </div>
          </header>

          <section className="mt-4 grid grid-cols-2 gap-6 text-[9.5pt]">
            <div className="rounded border border-neutral-300 p-3">
              <p className={dato}>Cliente</p>
              <p className="font-semibold">{c.cliente.razonSocial}</p>
              <p className="font-mono">
                {c.cliente.tipoIdentificacion === 'NIT' ? 'NIT' : c.cliente.tipoIdentificacion} {c.cliente.identificacion}
              </p>
              {(c.cliente.direccion || c.cliente.ciudad) && <p>{[c.cliente.direccion, c.cliente.ciudad].filter(Boolean).join(', ')}</p>}
              {(c.cliente.telefono || c.cliente.email) && <p>{[c.cliente.telefono, c.cliente.email].filter(Boolean).join(' · ')}</p>}
            </div>
            <div className="rounded border border-neutral-300 p-3">
              <p className={dato}>Entrega</p>
              {c.obra ? (
                <>
                  <p className="font-semibold">{c.obra.nombreObra}</p>
                  <p>{[c.obra.direccion, c.obra.ciudad].filter(Boolean).join(', ')}</p>
                  {(c.obra.contacto || c.obra.telefono) && <p>Recibe: {[c.obra.contacto, c.obra.telefono].filter(Boolean).join(' · ')}</p>}
                </>
              ) : (
                <p>{[c.cliente.direccion, c.cliente.ciudad].filter(Boolean).join(', ') || 'Retira en la sede'}</p>
              )}
              <p className="mt-1">Forma de pago: {c.cliente.plazoDias > 0 ? `crédito a ${c.cliente.plazoDias} días, sujeto a cupo` : 'de contado'}</p>
            </div>
          </section>

          <table className="mt-5 w-full border-collapse text-[9pt]">
            <thead>
              <tr className="border-y border-neutral-900 text-left text-[7.5pt] uppercase tracking-wider">
                <th className="py-1 pr-2 font-semibold">#</th>
                <th className="py-1 pr-2 font-semibold">Producto</th>
                <th className="py-1 pr-2 text-right font-semibold">Cantidad</th>
                <th className="py-1 pr-2 text-right font-semibold">Precio unit. con IVA</th>
                <th className="py-1 pr-2 text-right font-semibold">Desc.</th>
                <th className="py-1 pr-2 text-right font-semibold">IVA</th>
                <th className="py-1 text-right font-semibold">Total</th>
              </tr>
            </thead>
            <tbody>
              {c.lineas.map((l, i) => {
                const desc = Number(l.descuentoVolumenPct) + Number(l.descuentoManualPct);
                return (
                  <tr key={l.id} className="border-b border-neutral-300 align-top break-inside:avoid">
                    <td className="py-1 pr-2 font-mono text-neutral-500">{i + 1}</td>
                    <td className="py-1 pr-2">
                      <span className="font-semibold">{l.nombre}</span>
                      <span className="block font-mono text-[8pt] text-neutral-600">SKU {l.sku}</span>
                    </td>
                    <td className="whitespace-nowrap py-1 pr-2 text-right font-mono">
                      {formatoCantidad(l.cantidad)} {l.unidad}
                    </td>
                    <td className="whitespace-nowrap py-1 pr-2 text-right font-mono">{formatoPesos(l.precioUnitarioConIva)}</td>
                    <td className="whitespace-nowrap py-1 pr-2 text-right font-mono">{desc > 0 ? 'Incluido' : '—'}</td>
                    <td className="whitespace-nowrap py-1 pr-2 text-right font-mono">{Number(l.ivaPct) > 0 ? formatoPorcentaje(l.ivaPct) : 'Excl.'}</td>
                    <td className="whitespace-nowrap py-1 text-right font-mono">{formatoPesos(l.total)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <section className="mt-3 flex justify-end break-inside:avoid">
            <dl className="w-64 text-[9.5pt]">
              <div className="flex justify-between py-0.5">
                <dt>Subtotal</dt>
                <dd className="font-mono">{formatoPesos(c.subtotal)}</dd>
              </div>
              <div className="flex justify-between py-0.5">
                <dt>IVA</dt>
                <dd className="font-mono">{formatoPesos(c.impuestos)}</dd>
              </div>
              {Number(c.valorFlete) > 0 && (
                <div className="flex justify-between py-0.5">
                  <dt>Flete (sin IVA)</dt>
                  <dd className="font-mono">{formatoPesos(c.valorFlete)}</dd>
                </div>
              )}
              <div className="flex justify-between border-t-2 border-neutral-900 py-1 text-[11pt] font-bold">
                <dt>Total</dt>
                <dd className="font-mono">{formatoPesos(c.total)}</dd>
              </div>
            </dl>
          </section>

          {(c.condiciones || c.observaciones) && (
            <section className="mt-4 grid grid-cols-2 gap-4 text-[9pt] break-inside:avoid">
              {c.condiciones && (
                <div className="rounded border border-neutral-300 p-3">
                  <p className={dato}>Condiciones de entrega y flete</p>
                  <p className="whitespace-pre-line">{c.condiciones}</p>
                </div>
              )}
              {c.observaciones && (
                <div className="rounded border border-neutral-300 p-3">
                  <p className={dato}>Observaciones</p>
                  <p className="whitespace-pre-line">{c.observaciones}</p>
                </div>
              )}
            </section>
          )}

          <footer className="mt-10 grid grid-cols-2 gap-10 text-[8.5pt] text-neutral-600 break-inside:avoid">
            <div>
              <p>
                Precios en pesos colombianos, con IVA incluido en el precio unitario. Oferta válida hasta el {fechaCotizacion(c.vigenteHasta)} y sujeta a disponibilidad de inventario al
                momento de la compra. Cite el número {c.numero} al aceptarla.
              </p>
              <p className="mt-1">Asesor: {c.vendedor.nombre}</p>
            </div>
            <div className="self-end text-center">
              <div className="mb-1 border-b border-neutral-900 pt-10" />
              Aceptación del cliente
            </div>
          </footer>
        </article>
      </div>
    </>
  );
}