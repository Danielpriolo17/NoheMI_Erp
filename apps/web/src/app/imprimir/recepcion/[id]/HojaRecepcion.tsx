'use client';

import { ArrowLeft, Printer } from 'lucide-react';
import { NOMBRES_DISCREPANCIA, NOMBRES_ESTADO_RECEPCION, RecepcionDetalle } from '@nohemi/contracts';
import { useRecurso } from '@/hooks/useRecurso';
import { fechaOc } from '@/lib/compras';
import { formatoCantidadInv, formatoFechaHora } from '@/lib/inventario';

/**
 * RF-08 · Acta de recepción con sus discrepancias, para firmar con el transportador. En la vista
 * ciega es solo la constancia de lo contado (sin cantidades esperadas).
 */
export function HojaRecepcion({ id }: { id: string }) {
  const rec = useRecurso(`/compras/recepciones/${id}`, RecepcionDetalle);
  const volver = `/inventario/recepciones/${id}`;

  if (rec.error) {
    return (
      <main className="mx-auto max-w-md p-10 text-center text-sm text-nh-text">
        <p>{rec.error}</p>
        <a href={volver} className="mt-3 inline-block text-nh-primary-bright hover:underline">
          Volver a la recepción
        </a>
      </main>
    );
  }
  if (!rec.datos) return null;
  const r = rec.datos;
  const acta = r.acta ?? [];
  const titulo = r.ciega ? 'Constancia de conteo' : 'Acta de recepción';
  const dato = 'text-[8.5pt] uppercase tracking-wider text-neutral-500';

  return (
    <>
      <style>{'@page { size: letter; margin: 14mm 12mm; }'}</style>
      <header className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-nh-border bg-nh-surface px-4 py-2 text-[13px] text-nh-text print:hidden">
        <a href={volver} className="inline-flex items-center gap-1.5 text-nh-muted hover:text-nh-strong">
          <ArrowLeft size={15} /> Volver
        </a>
        <span className="font-semibold text-nh-strong">{titulo}</span>
        <span className="font-mono text-nh-muted">{r.numero}</span>
        <button
          type="button"
          onClick={() => window.print()}
          className="ml-auto inline-flex h-8 items-center gap-2 rounded-md bg-nh-primary px-3 font-medium text-white hover:bg-nh-primary-bright"
        >
          <Printer size={15} /> Imprimir
        </button>
      </header>

      <div className="bg-neutral-500/30 py-6 print:bg-transparent print:py-0">
        <article className="mx-auto w-[216mm] max-w-full bg-white px-[12mm] py-[14mm] text-[10pt] leading-snug text-neutral-900 shadow-xl print:w-auto print:p-0 print:shadow-none [font-variant-numeric:tabular-nums]">
          <header className="flex items-start justify-between gap-6 border-b-2 border-neutral-900 pb-3">
            <div>
              <p className="text-[15pt] font-bold tracking-tight">NoheMI · Ferretería y materiales</p>
              <p className="text-[9pt] text-neutral-600">
                {r.bodega.sucursal} · {r.bodega.nombre} ({r.bodega.codigo})
              </p>
            </div>
            <div className="text-right">
              <p className="text-[9pt] uppercase tracking-wider text-neutral-600">{titulo}</p>
              <p className="font-mono text-[15pt] font-bold">{r.numero}</p>
              <p className="text-[9pt]">{NOMBRES_ESTADO_RECEPCION[r.estado]}</p>
            </div>
          </header>

          <section className="mt-4 grid grid-cols-3 gap-4 text-[9.5pt]">
            <div>
              <p className={dato}>Proveedor</p>
              <p className="font-semibold">{r.proveedor.razonSocial}</p>
              <p className="font-mono">NIT {r.proveedor.identificacion}</p>
            </div>
            <div>
              <p className={dato}>Documentos</p>
              <p>
                Orden <span className="font-mono">{r.ordenCompra.numero}</span>
              </p>
              <p>
                Factura <span className="font-mono">{r.facturaNumero ?? '—'}</span>
                {r.remisionProveedor ? (
                  <>
                    {' '}
                    · remisión <span className="font-mono">{r.remisionProveedor}</span>
                  </>
                ) : null}
              </p>
            </div>
            <div>
              <p className={dato}>Conteo</p>
              <p>{r.recibidoPor}</p>
              <p className="font-mono">{formatoFechaHora(r.creadoEn)}</p>
            </div>
          </section>

          <table className="mt-5 w-full border-collapse text-[9pt]">
            <thead>
              <tr className="border-y border-neutral-900 text-left text-[7.5pt] uppercase tracking-wider">
                <th className="py-1 pr-2 font-semibold">Producto</th>
                {!r.ciega && <th className="py-1 pr-2 text-right font-semibold">Esperado</th>}
                <th className="py-1 pr-2 text-right font-semibold">Contado</th>
                <th className="py-1 pr-2 text-right font-semibold">Averiado</th>
                {!r.ciega && <th className="py-1 text-right font-semibold">{r.estado === 'APROBADA' ? 'Ingresó' : 'Aceptable'}</th>}
              </tr>
            </thead>
            <tbody>
              {r.lineasDetalle.map((l) => (
                <tr key={l.id} className="border-b border-neutral-300 align-top break-inside:avoid">
                  <td className="py-1 pr-2">
                    <span className="font-semibold">{l.producto.nombre}</span>
                    <span className="block font-mono text-[8pt] text-neutral-600">
                      SKU {l.producto.sku}
                      {!l.lineaOcId ? ' · no pedido' : ''}
                      {l.series.length ? ` · series ${l.series.join(', ')}` : ''}
                    </span>
                  </td>
                  {!r.ciega && <td className="whitespace-nowrap py-1 pr-2 text-right font-mono">{formatoCantidadInv(l.esperadaBase ?? 0)}</td>}
                  <td className="whitespace-nowrap py-1 pr-2 text-right font-mono font-semibold">
                    {formatoCantidadInv(l.contadaBase)} {l.producto.unidadBase}
                  </td>
                  <td className="whitespace-nowrap py-1 pr-2 text-right font-mono">{formatoCantidadInv(l.averiadaBase)}</td>
                  {!r.ciega && <td className="whitespace-nowrap py-1 text-right font-mono">{formatoCantidadInv(l.aceptadaBase ?? 0)}</td>}
                </tr>
              ))}
            </tbody>
          </table>

          {!r.ciega && (
            <section className="mt-5 break-inside:avoid">
              <h2 className="mb-1 text-[10pt] font-bold uppercase tracking-wider">Discrepancias</h2>
              {acta.length === 0 ? (
                <p className="text-[9pt] text-neutral-600">Sin diferencias frente a la orden de compra.</p>
              ) : (
                <table className="w-full border-collapse text-[9pt]">
                  <tbody>
                    {acta.map((a) => (
                      <tr key={a.id} className="border-b border-neutral-300">
                        <td className="py-1 pr-2 font-semibold">{NOMBRES_DISCREPANCIA[a.tipo]}</td>
                        <td className="py-1 pr-2">
                          {a.producto.nombre} <span className="font-mono text-[8pt]">({a.producto.sku})</span>
                          {a.observacion ? <span className="block text-[8pt] text-neutral-600">{a.observacion}</span> : null}
                        </td>
                        <td className="whitespace-nowrap py-1 pr-2 text-right font-mono">
                          {formatoCantidadInv(a.cantidadBase)} {a.producto.unidadBase}
                        </td>
                        <td className="py-1 text-right text-[8.5pt]">
                          {a.estado === 'PENDIENTE' ? 'Por decidir' : a.estado === 'RECHAZADO' ? (a.tipo === 'SOBRANTE' ? 'Devuelto' : 'Rechazado') : 'Aprobado'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {r.observacion && <p className="mt-2 text-[9pt]">Nota: {r.observacion}</p>}
            </section>
          )}

          <footer className="mt-14 grid grid-cols-3 gap-8 text-center text-[8.5pt] text-neutral-600 break-inside:avoid">
            {[
              ['Recibió (bodega)', r.recibidoPor],
              ['Entregó (transportador)', 'Nombre y cédula'],
              ['Aprobó (gerencia)', r.aprobadaPor ?? (r.estado === 'APROBADA' ? 'Sin diferencias' : '')],
            ].map(([rol, nombre]) => (
              <div key={rol}>
                <div className="mb-1 border-b border-neutral-900 pt-10" />
                <p className="font-semibold text-neutral-900">{rol}</p>
                <p>{nombre}</p>
              </div>
            ))}
          </footer>
          <p className="mt-6 text-[8pt] text-neutral-500">
            Fecha contable {fechaOc(r.fechaContable)} · impreso {formatoFechaHora(new Date().toISOString())}
          </p>
        </article>
      </div>
    </>
  );
}