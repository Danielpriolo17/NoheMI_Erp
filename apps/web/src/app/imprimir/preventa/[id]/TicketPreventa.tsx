'use client';

import { useEffect, useRef } from 'react';
import { ArrowLeft, Printer } from 'lucide-react';
import { PreventaDetalle } from '@nohemi/contracts';
import { CodigoBarrasSvg } from '@/components/catalogo/CodigoBarrasSvg';
import { useRecurso } from '@/hooks/useRecurso';
import { formatoCantidad } from '@/lib/catalogo';
import { formatoPesos } from '@/lib/formato';
import { formatoFechaHora } from '@/lib/inventario';

/**
 * RF-14a · Tirilla de 80 mm (área útil de 72 mm) con el código de barras del ticket. No es un
 * documento fiscal: la factura la emite la caja al cobrar. Se imprime sola al abrir la página.
 */
export function TicketPreventa({ id }: { id: string }) {
  const pv = useRecurso(`/ventas/preventas/${id}`, PreventaDetalle);
  const volver = `/ventas/preventas/${id}`;
  const impreso = useRef(false);

  useEffect(() => {
    if (pv.datos?.estado === 'ABIERTA' && !impreso.current) {
      impreso.current = true;
      // Deja pintar el código de barras antes de abrir el diálogo de impresión
      const t = setTimeout(() => window.print(), 300);
      return () => clearTimeout(t);
    }
  }, [pv.datos]);

  if (pv.error) {
    return (
      <main className="mx-auto max-w-md p-10 text-center text-sm text-nh-text">
        <p>{pv.error}</p>
        <a href={volver} className="mt-3 inline-block text-nh-primary-bright hover:underline">
          Volver a la preventa
        </a>
      </main>
    );
  }
  if (!pv.datos) return null;
  const p = pv.datos;
  const abierta = p.estado === 'ABIERTA';

  return (
    <>
      <style>{'@page { size: 80mm auto; margin: 3mm 4mm; }'}</style>
      <header className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-nh-border bg-nh-surface px-4 py-2 text-[13px] text-nh-text print:hidden">
        <a href={volver} className="inline-flex items-center gap-1.5 text-nh-muted hover:text-nh-strong">
          <ArrowLeft size={15} /> Volver
        </a>
        <span className="font-semibold text-nh-strong">Ticket de preventa</span>
        <span className="font-mono text-nh-muted">{p.codigoTicket}</span>
        {!abierta && <span className="text-nh-warning">Este ticket ya no se puede cobrar</span>}
        <button
          type="button"
          onClick={() => window.print()}
          className="ml-auto inline-flex h-8 items-center gap-2 rounded-md bg-nh-primary px-3 font-medium text-white hover:bg-nh-primary-bright"
        >
          <Printer size={15} /> Imprimir
        </button>
      </header>

      <div className="bg-neutral-500/30 py-6 print:bg-transparent print:py-0">
        <article className="mx-auto w-[72mm] bg-white px-[2mm] py-[3mm] font-mono text-[8.5pt] leading-tight text-black shadow-xl print:w-auto print:p-0 print:shadow-none [font-variant-numeric:tabular-nums]">
          <header className="text-center">
            <p className="text-[11pt] font-bold">NoheMI · Ferretería</p>
            <p>{p.sucursal.nombre}</p>
            <p className="mt-1 border-y border-dashed border-black py-1 text-[10pt] font-bold uppercase tracking-wider">Preventa · pague en caja</p>
          </header>

          <div className="mt-2 flex justify-center">
            {abierta ? <CodigoBarrasSvg codigo={p.codigoTicket} altoMm={14} anchoMm={66} textoPt={10} /> : <p className="py-4 text-center font-bold uppercase">{p.estado}</p>}
          </div>

          <dl className="mt-2 space-y-0.5">
            <div className="flex justify-between gap-2">
              <dt>Fecha</dt>
              <dd>{formatoFechaHora(p.creadoEn)}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>Vence</dt>
              <dd className="font-bold">{formatoFechaHora(p.expiraEn)}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>Vendedor</dt>
              <dd className="truncate">{p.vendedor.nombre}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>Cliente</dt>
              <dd className="truncate text-right">{p.cliente ? `${p.cliente.razonSocial} ${p.cliente.identificacion}` : 'Consumidor final'}</dd>
            </div>
          </dl>

          <table className="mt-2 w-full border-t border-dashed border-black">
            <tbody>
              {p.lineasDetalle.map((l) => (
                <tr key={l.id} className="align-top">
                  <td className="py-0.5 pr-1">
                    <span className="block">{l.nombre}</span>
                    <span className="block text-[7.5pt]">
                      {formatoCantidad(l.cantidad)} {l.unidad} × {formatoPesos(l.precioUnitarioConIva)}
                    </span>
                  </td>
                  <td className="whitespace-nowrap py-0.5 text-right">{formatoPesos(l.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <dl className="mt-1 border-t border-dashed border-black pt-1">
            <div className="flex justify-between">
              <dt>Subtotal</dt>
              <dd>{formatoPesos(p.subtotal)}</dd>
            </div>
            <div className="flex justify-between">
              <dt>IVA</dt>
              <dd>{formatoPesos(p.impuestos)}</dd>
            </div>
            <div className="flex justify-between text-[11pt] font-bold">
              <dt>TOTAL</dt>
              <dd>{formatoPesos(p.total)}</dd>
            </div>
          </dl>
          {p.observaciones && <p className="mt-2 border-t border-dashed border-black pt-1">Nota: {p.observaciones}</p>}
          <p className="mt-2 text-center text-[7.5pt]">Documento no fiscal. La factura se entrega al pagar en caja.</p>
        </article>
      </div>
    </>
  );
}