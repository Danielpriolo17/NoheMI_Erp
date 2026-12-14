'use client';

import { ArrowLeft, Printer } from 'lucide-react';
import { CertificadoSerie, NOMBRES_ESTADO_SERIE } from '@nohemi/contracts';
import { useRecurso } from '@/hooks/useRecurso';
import { NOMBRES_DOCUMENTO, formatoFechaHora, formatoFechaSimple } from '@/lib/inventario';

/** RF-09 · Certificado de trazabilidad de un número de serie, en papel blanco tamaño carta. */
export function HojaCertificado({ id }: { id: string }) {
  const c = useRecurso(`/inventario/series/${id}`, CertificadoSerie);

  if (c.error) {
    return (
      <main className="mx-auto max-w-md p-10 text-center text-sm text-nh-text">
        <p>{c.error}</p>
        <a href="/inventario/series" className="mt-3 inline-block text-nh-primary-bright hover:underline">
          Volver a números de serie
        </a>
      </main>
    );
  }
  if (!c.datos) return null;
  const d = c.datos;
  const dato = 'border-b border-neutral-300 py-1.5';

  return (
    <>
      <style>{'@page { size: letter; margin: 16mm 14mm; }'}</style>
      <header className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-nh-border bg-nh-surface px-4 py-2 text-[13px] text-nh-text print:hidden">
        <a href="/inventario/series" className="inline-flex items-center gap-1.5 text-nh-muted hover:text-nh-strong">
          <ArrowLeft size={15} /> Volver
        </a>
        <span className="font-semibold text-nh-strong">Certificado de trazabilidad</span>
        <span className="font-mono text-nh-muted">{d.numero}</span>
        <button
          type="button"
          onClick={() => window.print()}
          className="ml-auto inline-flex h-8 items-center gap-2 rounded-md bg-nh-primary px-3 font-medium text-white hover:bg-nh-primary-bright"
        >
          <Printer size={15} /> Imprimir
        </button>
      </header>

      <div className="bg-neutral-500/30 py-6 print:bg-transparent print:py-0">
        <article className="mx-auto w-[216mm] max-w-full bg-white px-[14mm] py-[16mm] text-[11pt] leading-snug text-neutral-900 shadow-xl print:w-auto print:p-0 print:shadow-none [font-variant-numeric:tabular-nums]">
          <header className="flex items-start justify-between gap-6 border-b-2 border-neutral-900 pb-3">
            <div>
              <p className="text-[16pt] font-bold tracking-tight">NoheMI · Ferretería y materiales</p>
              {d.sucursal && (
                <p className="text-[9.5pt] text-neutral-600">
                  {d.sucursal.nombre}
                  {d.sucursal.direccion ? ` · ${d.sucursal.direccion}` : ''}
                  {d.sucursal.ciudad ? ` · ${d.sucursal.ciudad}` : ''}
                  {d.sucursal.telefono ? ` · Tel. ${d.sucursal.telefono}` : ''}
                </p>
              )}
            </div>
            <div className="text-right">
              <p className="text-[9pt] uppercase tracking-wider text-neutral-600">Certificado de trazabilidad</p>
              <p className="font-mono text-[14pt] font-bold">{d.numero}</p>
            </div>
          </header>

          <section className="mt-5 grid grid-cols-2 gap-x-8 text-[10pt]">
            <dl className="contents">
              <div className={dato}>
                <dt className="text-[8.5pt] uppercase tracking-wider text-neutral-500">Producto</dt>
                <dd className="font-semibold">{d.producto.nombre}</dd>
              </div>
              <div className={dato}>
                <dt className="text-[8.5pt] uppercase tracking-wider text-neutral-500">SKU</dt>
                <dd className="font-mono">{d.producto.sku}</dd>
              </div>
              <div className={dato}>
                <dt className="text-[8.5pt] uppercase tracking-wider text-neutral-500">Marca</dt>
                <dd>{d.marca ?? '—'}</dd>
              </div>
              <div className={dato}>
                <dt className="text-[8.5pt] uppercase tracking-wider text-neutral-500">Referencia del fabricante</dt>
                <dd className="font-mono">{d.referenciaFabricante ?? '—'}</dd>
              </div>
              <div className={dato}>
                <dt className="text-[8.5pt] uppercase tracking-wider text-neutral-500">Estado actual</dt>
                <dd className="font-semibold">{NOMBRES_ESTADO_SERIE[d.estado]}</dd>
              </div>
              <div className={dato}>
                <dt className="text-[8.5pt] uppercase tracking-wider text-neutral-500">Ubicación</dt>
                <dd>{d.bodega ? `${d.bodega.nombre} (${d.bodega.codigo})` : 'Fuera de bodega'}</dd>
              </div>
              <div className={dato}>
                <dt className="text-[8.5pt] uppercase tracking-wider text-neutral-500">Garantía</dt>
                <dd>{d.producto.garantiaDias > 0 ? `${d.producto.garantiaDias} días` : 'Sin garantía del almacén'}</dd>
              </div>
              <div className={dato}>
                <dt className="text-[8.5pt] uppercase tracking-wider text-neutral-500">Garantía vigente hasta</dt>
                <dd className={d.garantiaHasta ? 'font-mono' : undefined}>{d.garantiaHasta ? formatoFechaSimple(d.garantiaHasta) : d.producto.garantiaDias > 0 ? 'Corre desde la venta' : '—'}</dd>
              </div>
            </dl>
          </section>

          <section className="mt-6">
            <h2 className="mb-2 text-[10pt] font-bold uppercase tracking-wider">Historia del número de serie</h2>
            <table className="w-full border-collapse text-[9pt]">
              <thead>
                <tr className="border-y border-neutral-900 text-left text-[8pt] uppercase tracking-wider">
                  <th className="py-1 pr-2 font-semibold">Fecha</th>
                  <th className="py-1 pr-2 font-semibold">Documento</th>
                  <th className="py-1 pr-2 font-semibold">Cambio de estado</th>
                  <th className="py-1 pr-2 font-semibold">Bodega</th>
                  <th className="py-1 font-semibold">Usuario</th>
                </tr>
              </thead>
              <tbody>
                {d.movimientos.map((m, i) => (
                  <tr key={`${m.documento.id}-${i}`} className="border-b border-neutral-300 align-top break-inside:avoid">
                    <td className="whitespace-nowrap py-1 pr-2 font-mono">{formatoFechaHora(m.fecha)}</td>
                    <td className="py-1 pr-2">
                      {NOMBRES_DOCUMENTO[m.documento.tipo] ?? m.documento.tipo} <span className="font-mono">{m.documento.numero}</span>
                    </td>
                    <td className="py-1 pr-2">
                      {m.estadoAnterior ? `${NOMBRES_ESTADO_SERIE[m.estadoAnterior]} → ` : 'Ingreso → '}
                      <span className="font-semibold">{NOMBRES_ESTADO_SERIE[m.estadoNuevo]}</span>
                    </td>
                    <td className="py-1 pr-2">{m.bodega ? m.bodega.codigo : '—'}</td>
                    <td className="py-1">{m.usuario}</td>
                  </tr>
                ))}
                {d.movimientos.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-3 text-center text-neutral-500">
                      Sin movimientos registrados.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </section>

          <footer className="mt-10 grid grid-cols-2 gap-10 text-[9pt] text-neutral-600 break-inside:avoid">
            <p>
              Certificamos que el número de serie <span className="font-mono font-semibold text-neutral-900">{d.numero}</span> corresponde al producto descrito y que su historia proviene del registro
              inalterable de inventario de NoheMI.
              <br />
              Emitido el <span className="font-mono">{formatoFechaHora(d.emitidoEn)}</span>.
            </p>
            <div className="self-end text-center">
              <div className="mb-1 border-b border-neutral-900 pt-10" />
              Firma y sello autorizado
            </div>
          </footer>
        </article>
      </div>
    </>
  );
}