'use client';

import { ArrowLeft, Printer } from 'lucide-react';
import { ConteoDetalle } from '@nohemi/contracts';
import { useRecurso } from '@/hooks/useRecurso';
import { lineasDeRonda } from '@/lib/conteos';
import { formatoFechaHora } from '@/lib/inventario';

/**
 * RF-11 · Planilla ciega para contar a mano: productos en orden de recorrido (ubicación), sin
 * saldo del sistema, con espacio para lo contado. En reconteo trae solo lo que se debe recontar.
 */
export function PlanillaConteo({ id }: { id: string }) {
  const conteo = useRecurso(`/inventario/conteos/${id}`, ConteoDetalle);
  const volver = `/inventario/conteos/${id}`;
  if (conteo.error) {
    return (
      <main className="mx-auto max-w-md p-10 text-center text-sm text-nh-text">
        <p>{conteo.error}</p>
        <a href={volver} className="mt-3 inline-block text-nh-primary-bright hover:underline">
          Volver al conteo
        </a>
      </main>
    );
  }
  const c = conteo.datos;
  if (!c) return null;
  const recuento = c.estado === 'EN_RECONTEO';
  const lineas = lineasDeRonda(c);
  const dato = 'text-[8.5pt] uppercase tracking-wider text-neutral-500';

  return (
    <>
      <style>{'@page { size: letter; margin: 12mm; }'}</style>
      <header className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-nh-border bg-nh-surface px-4 py-2 text-[13px] text-nh-text print:hidden">
        <a href={volver} className="inline-flex items-center gap-1.5 text-nh-muted hover:text-nh-strong">
          <ArrowLeft size={15} /> Volver
        </a>
        <span className="font-semibold text-nh-strong">Planilla de {recuento ? 'reconteo' : 'conteo'}</span>
        <span className="font-mono text-nh-muted">{c.numero}</span>
        <button
          type="button"
          onClick={() => window.print()}
          className="ml-auto inline-flex h-8 items-center gap-2 rounded-md bg-nh-primary px-3 font-medium text-white hover:bg-nh-primary-bright"
        >
          <Printer size={15} /> Imprimir
        </button>
      </header>

      <div className="bg-neutral-500/30 py-6 print:bg-transparent print:py-0">
        <article className="mx-auto w-[216mm] max-w-full bg-white px-[12mm] py-[12mm] text-[10pt] leading-snug text-neutral-900 shadow-xl print:w-auto print:p-0 print:shadow-none [font-variant-numeric:tabular-nums]">
          <header className="flex items-start justify-between gap-6 border-b-2 border-neutral-900 pb-3">
            <div>
              <p className="text-[15pt] font-bold tracking-tight">NoheMI · Toma física</p>
              <p className="text-[9pt] text-neutral-600">Conteo ciego: registre solo lo que encuentra físicamente, incluida la mercancía en custodia.</p>
            </div>
            <div className="text-right">
              <p className="text-[9pt] uppercase tracking-wider text-neutral-600">{recuento ? 'Planilla de reconteo' : 'Planilla de conteo'}</p>
              <p className="font-mono text-[15pt] font-bold">{c.numero}</p>
              {c.urgente && <p className="text-[9pt] font-semibold">URGENTE</p>}
            </div>
          </header>
          <section className="mt-3 grid grid-cols-3 gap-4 text-[9.5pt]">
            <div>
              <p className={dato}>Bodega</p>
              <p className="font-semibold">{c.bodega.nombre}</p>
              <p>{c.bodega.sucursal}</p>
            </div>
            <div>
              <p className={dato}>Alcance</p>
              <p>{c.alcance}</p>
            </div>
            <div>
              <p className={dato}>Corte</p>
              <p className="font-mono">{formatoFechaHora(c.corteEn)}</p>
            </div>
          </section>

          <table className="mt-4 w-full border-collapse text-[9pt]">
            <thead>
              <tr className="border-y border-neutral-900 text-left text-[7.5pt] uppercase tracking-wider">
                <th className="w-8 py-1 pr-2 font-semibold">#</th>
                <th className="py-1 pr-2 font-semibold">Ubicación</th>
                <th className="py-1 pr-2 font-semibold">Producto</th>
                <th className="py-1 pr-2 font-semibold">Unidad</th>
                <th className="w-28 py-1 text-right font-semibold">Contado</th>
              </tr>
            </thead>
            <tbody>
              {lineas.map((l, i) => (
                <tr key={l.id} className="border-b border-neutral-300 align-top break-inside:avoid">
                  <td className="py-1.5 pr-2 font-mono text-neutral-600">{i + 1}</td>
                  <td className="py-1.5 pr-2 font-mono">{l.ubicacion ?? '—'}</td>
                  <td className="py-1.5 pr-2">
                    <span className="font-semibold">{l.producto.nombre}</span>
                    <span className="block font-mono text-[8pt] text-neutral-600">
                      SKU {l.producto.sku}
                      {l.producto.controlaSerie ? ' · anote cada número de serie al respaldo' : ''}
                    </span>
                  </td>
                  <td className="py-1.5 pr-2 font-mono">{l.producto.unidadBase}</td>
                  <td className="py-1.5 text-right font-mono">______________</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 text-[8.5pt] text-neutral-600">Escriba 0 si no encontró unidades. Productos encontrados que no están en la lista: anótelos al final con su SKU y cantidad.</p>
          <footer className="mt-14 grid grid-cols-2 gap-10 text-center text-[8.5pt] text-neutral-600 break-inside:avoid">
            {[recuento ? 'Recontó (nombre y firma)' : 'Contó (nombre y firma)', 'Fecha y hora de terminación'].map((rol) => (
              <div key={rol}>
                <div className="mb-1 border-b border-neutral-900 pt-10" />
                <p className="font-semibold text-neutral-900">{rol}</p>
              </div>
            ))}
          </footer>
        </article>
      </div>
    </>
  );
}