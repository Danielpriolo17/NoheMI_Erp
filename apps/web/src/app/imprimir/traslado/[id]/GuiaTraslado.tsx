'use client';

import { ArrowLeft, Printer } from 'lucide-react';
import { NOMBRES_ESTADO_TRASLADO, TrasladoDetalle } from '@nohemi/contracts';
import { useRecurso } from '@/hooks/useRecurso';
import { fechaOc } from '@/lib/compras';
import { formatoCantidadInv, formatoFechaHora } from '@/lib/inventario';

/**
 * RF-10 · Guía que acompaña la mercancía entre bodegas: lo despachado, quién lo lleva y en qué
 * vehículo, con espacio para las firmas de entrega y recibo. Quien hace el conteo ciego no la ve.
 */
export function GuiaTraslado({ id }: { id: string }) {
  const tr = useRecurso(`/inventario/traslados/${id}`, TrasladoDetalle);
  const volver = `/inventario/traslados/${id}`;

  if (tr.error || tr.datos?.ciega) {
    return (
      <main className="mx-auto max-w-md p-10 text-center text-sm text-nh-text">
        <p>{tr.error ?? 'La guía no está disponible durante el conteo ciego en el destino.'}</p>
        <a href={volver} className="mt-3 inline-block text-nh-primary-bright hover:underline">
          Volver al traslado
        </a>
      </main>
    );
  }
  if (!tr.datos) return null;
  const t = tr.datos;
  const dato = 'text-[8.5pt] uppercase tracking-wider text-neutral-500';
  const recibido = t.estado === 'RECIBIDO' || t.estado === 'RECIBIDO_CON_DIFERENCIA';

  return (
    <>
      <style>{'@page { size: letter; margin: 14mm 12mm; }'}</style>
      <header className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-nh-border bg-nh-surface px-4 py-2 text-[13px] text-nh-text print:hidden">
        <a href={volver} className="inline-flex items-center gap-1.5 text-nh-muted hover:text-nh-strong">
          <ArrowLeft size={15} /> Volver
        </a>
        <span className="font-semibold text-nh-strong">Guía de traslado</span>
        <span className="font-mono text-nh-muted">{t.numero}</span>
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
              <p className="text-[9pt] text-neutral-600">Traslado interno de mercancía · no es documento de venta</p>
            </div>
            <div className="text-right">
              <p className="text-[9pt] uppercase tracking-wider text-neutral-600">Guía de traslado</p>
              <p className="font-mono text-[15pt] font-bold">{t.numero}</p>
              <p className="text-[9pt]">{NOMBRES_ESTADO_TRASLADO[t.estado]}</p>
            </div>
          </header>

          <section className="mt-4 grid grid-cols-3 gap-4 text-[9.5pt]">
            <div>
              <p className={dato}>Origen</p>
              <p className="font-semibold">{t.origen.sucursal}</p>
              <p>
                {t.origen.nombre} <span className="font-mono">({t.origen.codigo})</span>
              </p>
              <p className="mt-1 text-[8.5pt] text-neutral-600">
                Despachó {t.despachadoPor} · <span className="font-mono">{formatoFechaHora(t.despachadoEn)}</span>
              </p>
            </div>
            <div>
              <p className={dato}>Destino</p>
              <p className="font-semibold">{t.destino.sucursal}</p>
              <p>
                {t.destino.nombre} <span className="font-mono">({t.destino.codigo})</span>
              </p>
              <p className="mt-1 text-[8.5pt] text-neutral-600">
                Confirmar antes de <span className="font-mono">{formatoFechaHora(t.limiteConfirmacion)}</span>
              </p>
            </div>
            <div>
              <p className={dato}>Transporte</p>
              <p className="font-semibold">{t.responsableTransporte}</p>
              <p>{t.transportador ?? 'Transporte propio'}</p>
              <p>
                Placa <span className="font-mono">{t.vehiculoPlaca ?? '—'}</span>
              </p>
            </div>
          </section>

          <table className="mt-5 w-full border-collapse text-[9pt]">
            <thead>
              <tr className="border-y border-neutral-900 text-left text-[7.5pt] uppercase tracking-wider">
                <th className="w-8 py-1 pr-2 font-semibold">#</th>
                <th className="py-1 pr-2 font-semibold">Producto</th>
                <th className="py-1 pr-2 text-right font-semibold">Despachado</th>
                <th className="py-1 text-right font-semibold">{recibido ? 'Recibido' : 'Recibido (a mano)'}</th>
              </tr>
            </thead>
            <tbody>
              {t.lineasDetalle.map((l, i) => (
                <tr key={l.id} className="border-b border-neutral-300 align-top break-inside:avoid">
                  <td className="py-1 pr-2 font-mono text-neutral-600">{i + 1}</td>
                  <td className="py-1 pr-2">
                    <span className="font-semibold">{l.producto.nombre}</span>
                    <span className="block font-mono text-[8pt] text-neutral-600">
                      SKU {l.producto.sku}
                      {l.seriesEnviadas?.length ? ` · series ${l.seriesEnviadas.join(', ')}` : ''}
                    </span>
                  </td>
                  <td className="whitespace-nowrap py-1 pr-2 text-right font-mono font-semibold">
                    {formatoCantidadInv(l.enviadaBase ?? 0)} {l.producto.unidadBase}
                  </td>
                  <td className="whitespace-nowrap py-1 text-right font-mono">{recibido && l.recibidaBase !== null ? formatoCantidadInv(l.recibidaBase) : '__________'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {t.observacion && <p className="mt-2 text-[9pt]">Nota: {t.observacion}</p>}
          <p className="mt-3 text-[8.5pt] text-neutral-600">
            El responsable del transporte responde por la mercancía hasta que el destino la cuente y confirme. Lo que falte en el conteo queda en investigación a su cargo.
          </p>

          <footer className="mt-14 grid grid-cols-3 gap-8 text-center text-[8.5pt] text-neutral-600 break-inside:avoid">
            {[
              ['Despachó (origen)', t.despachadoPor],
              ['Transportó', t.responsableTransporte],
              ['Recibió (destino)', t.recibidoPor ?? 'Nombre y cédula'],
            ].map(([rol, nombre]) => (
              <div key={rol}>
                <div className="mb-1 border-b border-neutral-900 pt-10" />
                <p className="font-semibold text-neutral-900">{rol}</p>
                <p>{nombre}</p>
              </div>
            ))}
          </footer>
          <p className="mt-6 text-[8pt] text-neutral-500">
            Fecha contable {fechaOc(t.fechaContable)} · impreso {formatoFechaHora(new Date().toISOString())}
          </p>
        </article>
      </div>
    </>
  );
}