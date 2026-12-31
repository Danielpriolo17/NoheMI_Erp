'use client';

import { useEffect, useRef } from 'react';
import { ArrowLeft, Printer } from 'lucide-react';
import { ValeDetalle } from '@nohemi/contracts';
import { useRecurso } from '@/hooks/useRecurso';
import { formatoCantidad } from '@/lib/catalogo';
import { ALTO_FIRMA, ANCHO_FIRMA, ESTADOS_ALISTAMIENTO } from '@/lib/entregas';
import { formatoFechaHora } from '@/lib/inventario';

/**
 * RF-15 · Vale de retiro parcial (80 mm, sin precios): quién retira, qué se lleva, lo que sigue en
 * custodia y la firma. Una copia queda para la empresa y otra para el cliente.
 */
export function TirillaVale({ id }: { id: string }) {
  const v = useRecurso(`/entregas/vales/${id}`, ValeDetalle);
  const impreso = useRef(false);

  useEffect(() => {
    if (v.datos && !impreso.current) {
      impreso.current = true;
      const t = setTimeout(() => window.print(), 300);
      return () => clearTimeout(t);
    }
  }, [v.datos]);

  if (v.error) {
    return (
      <main className="mx-auto max-w-md p-10 text-center text-sm text-nh-text">
        <p>{v.error}</p>
        <a href="/ventas/custodia" className="mt-3 inline-block text-nh-primary-bright hover:underline">
          Volver a custodia
        </a>
      </main>
    );
  }
  if (!v.datos) return null;
  const d = v.datos;

  return (
    <>
      <style>{'@page { size: 80mm auto; margin: 3mm 4mm; }'}</style>
      <header className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-nh-border bg-nh-surface px-4 py-2 text-[13px] text-nh-text print:hidden">
        <a href="/ventas/custodia" className="inline-flex items-center gap-1.5 text-nh-muted hover:text-nh-strong">
          <ArrowLeft size={15} /> Custodia
        </a>
        <span className="font-semibold text-nh-strong">Vale de retiro</span>
        <span className="font-mono text-nh-muted">{d.numero}</span>
        <span className="text-nh-muted">
          {d.alistamiento.numero}: {ESTADOS_ALISTAMIENTO[d.alistamiento.estado].etiqueta.toLowerCase()}
          {d.salida ? ` · ${d.salida.numero}` : ''}
        </span>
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
            <p>{d.bodega}</p>
            <p className="mt-1 border-y border-dashed border-black py-1 text-[10pt] font-bold uppercase tracking-wider">Vale de retiro parcial</p>
            <p className="mt-1 text-[12pt] font-bold">{d.numero}</p>
          </header>

          <dl className="mt-2 space-y-0.5">
            <div className="flex justify-between gap-2">
              <dt>Fecha</dt>
              <dd>{formatoFechaHora(d.creadoEn)}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>Factura</dt>
              <dd>{d.factura.documento}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>Cliente</dt>
              <dd className="truncate text-right">{d.cliente.razonSocial}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>Doc.</dt>
              <dd>{d.cliente.identificacion}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>Alistamiento</dt>
              <dd>{d.alistamiento.numero}</dd>
            </div>
          </dl>

          <table className="mt-2 w-full border-t border-dashed border-black">
            <thead>
              <tr className="text-[7.5pt]">
                <th className="py-0.5 text-left font-normal">Producto</th>
                <th className="py-0.5 text-right font-normal">Retira</th>
                <th className="py-0.5 pl-1 text-right font-normal">Queda</th>
              </tr>
            </thead>
            <tbody>
              {d.lineas.map((l) => (
                <tr key={l.sku} className="align-top">
                  <td className="py-0.5 pr-1">
                    <span className="block">{l.nombre}</span>
                    <span className="block text-[7.5pt]">
                      {l.sku} · {l.unidad}
                    </span>
                  </td>
                  <td className="whitespace-nowrap py-0.5 text-right font-bold">{formatoCantidad(l.cantidad)}</td>
                  <td className="whitespace-nowrap py-0.5 pl-1 text-right">{formatoCantidad(l.pendienteDespues)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <section className="mt-2 border-t border-dashed border-black pt-1">
            <p>Retira: {d.persona.nombre}</p>
            <p>
              Documento: {d.persona.identificacion}
              {d.persona.cargo ? ` · ${d.persona.cargo}` : ''}
            </p>
            <p className="text-[7.5pt]">Documento verificado por {d.emitidoPor}</p>
            {d.firmaTrazo ? (
              <svg viewBox={`0 0 ${ANCHO_FIRMA} ${ALTO_FIRMA}`} className="mt-1 h-[22mm] w-full" role="img" aria-label={`Firma de ${d.persona.nombre}`}>
                <path d={d.firmaTrazo} fill="none" stroke="#000" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            ) : (
              <div className="mt-6 h-[14mm]" />
            )}
            <p className="border-t border-black pt-0.5 text-center text-[7.5pt]">Firma de quien retira{d.firmaFisica ? '' : ' (digital)'}</p>
          </section>
          {d.observaciones && <p className="mt-2 border-t border-dashed border-black pt-1">Nota: {d.observaciones}</p>}
          <p className="mt-2 text-center text-[7.5pt]">El material pendiente sigue en custodia de la empresa a nombre del cliente.</p>
        </article>
      </div>
    </>
  );
}