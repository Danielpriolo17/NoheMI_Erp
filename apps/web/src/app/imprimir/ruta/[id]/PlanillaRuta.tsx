'use client';

import { useEffect, useRef } from 'react';
import { ArrowLeft, Printer } from 'lucide-react';
import { ManifiestoRuta } from '@nohemi/contracts';
import { useRecurso } from '@/hooks/useRecurso';
import { ESTADOS_RUTA, formatoKg, formatoM3 } from '@/lib/despachos';
import { formatoFechaHora, formatoFechaSimple } from '@/lib/inventario';

/**
 * RF-16 · Planilla de reparto y manifiesto de carga (carta). En cargue lleva el QR de un solo uso
 * de cada entrega, que portería escanea al salir el vehículo (CB-07); sin cargue confirmado es una
 * planilla preliminar sin QR.
 */
export function PlanillaRuta({ id }: { id: string }) {
  const m = useRecurso(`/despachos/rutas/${id}/manifiesto`, ManifiestoRuta);
  const impreso = useRef(false);

  useEffect(() => {
    if (m.datos?.codigos.length && !impreso.current) {
      impreso.current = true;
      const t = setTimeout(() => window.print(), 400);
      return () => clearTimeout(t);
    }
  }, [m.datos]);

  if (m.error) {
    return (
      <main className="mx-auto max-w-md p-10 text-center text-sm text-nh-text">
        <p>{m.error}</p>
        <a href="/ventas/despachos?vista=rutas" className="mt-3 inline-block text-nh-primary-bright hover:underline">
          Volver a las rutas
        </a>
      </main>
    );
  }
  if (!m.datos) return null;
  const r = m.datos;
  const qr = new Map(r.codigos.map((c) => [c.salidaId, c]));
  const preliminar = r.estado === 'PLANEADA';

  return (
    <>
      <style>{'@page { size: letter; margin: 12mm 12mm; }'}</style>
      <header className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-nh-border bg-nh-surface px-4 py-2 text-[13px] text-nh-text print:hidden">
        <a href={`/ventas/despachos/rutas/${id}`} className="inline-flex items-center gap-1.5 text-nh-muted hover:text-nh-strong">
          <ArrowLeft size={15} /> {r.numero}
        </a>
        <span className="font-semibold text-nh-strong">Planilla de ruta y manifiesto de carga</span>
        {preliminar && <span className="text-nh-warning">Preliminar: los QR se imprimen al confirmar el cargue</span>}
        {r.estado === 'EN_RUTA' && <span className="text-nh-muted">La ruta ya salió: los QR no se vuelven a imprimir</span>}
        <button
          type="button"
          onClick={() => window.print()}
          className="ml-auto inline-flex h-8 items-center gap-2 rounded-md bg-nh-primary px-3 font-medium text-white hover:bg-nh-primary-bright"
        >
          <Printer size={15} /> Imprimir
        </button>
      </header>

      <div className="bg-neutral-500/30 py-6 print:bg-transparent print:py-0">
        <article className="mx-auto w-[216mm] bg-white p-[12mm] text-[9.5pt] leading-snug text-black shadow-xl print:w-auto print:p-0 print:shadow-none [font-variant-numeric:tabular-nums]">
          <header className="flex items-start justify-between gap-6 border-b-2 border-black pb-2">
            <div>
              <p className="text-[14pt] font-bold">NoheMI · Ferretería</p>
              <p>{r.sucursal.nombre}</p>
            </div>
            <div className="text-right">
              <p className="text-[12pt] font-bold uppercase tracking-wide">{preliminar ? 'Planilla de ruta (preliminar)' : 'Planilla de ruta'}</p>
              <p className="font-mono text-[14pt] font-bold">{r.numero}</p>
              <p>
                {formatoFechaSimple(r.fecha)} · {ESTADOS_RUTA[r.estado].etiqueta}
              </p>
            </div>
          </header>

          <dl className="mt-2 grid grid-cols-4 gap-x-4 gap-y-1">
            <div>
              <dt className="text-[8pt] uppercase text-neutral-600">Vehículo</dt>
              <dd className="font-mono font-bold">{r.vehiculo.placa}</dd>
              <dd className="text-[8.5pt]">{r.vehiculo.tipo === 'TERCERO' ? 'Tercerizado' : 'Propio'}{r.vehiculo.descripcion ? ` · ${r.vehiculo.descripcion}` : ''}</dd>
            </div>
            <div>
              <dt className="text-[8pt] uppercase text-neutral-600">Conductor</dt>
              <dd className="font-bold">{r.conductor.nombre}</dd>
            </div>
            <div>
              <dt className="text-[8pt] uppercase text-neutral-600">Zona</dt>
              <dd>{r.zona?.nombre ?? 'Varias zonas'}</dd>
            </div>
            <div>
              <dt className="text-[8pt] uppercase text-neutral-600">Carga / capacidad</dt>
              <dd className="font-mono">
                {formatoKg(r.pesoKg)} / {formatoKg(r.vehiculo.capacidadKg)}
              </dd>
              <dd className="font-mono text-[8.5pt]">
                {formatoM3(r.volumenM3)} / {formatoM3(r.vehiculo.capacidadM3)}
              </dd>
            </div>
          </dl>
          {r.observaciones && <p className="mt-1 border-l-2 border-black pl-2">Indicaciones: {r.observaciones}</p>}

          <section className="mt-4 break-inside-avoid">
            <h2 className="border-b border-black pb-0.5 text-[10.5pt] font-bold uppercase">Manifiesto de carga</h2>
            <table className="mt-1 w-full">
              <thead className="text-left text-[8pt] uppercase text-neutral-600">
                <tr>
                  <th className="py-0.5 font-normal">SKU</th>
                  <th className="py-0.5 font-normal">Producto</th>
                  <th className="py-0.5 text-right font-normal">Cantidad</th>
                  <th className="py-0.5 text-right font-normal">Peso</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-300">
                {r.carga.map((c) => (
                  <tr key={c.sku}>
                    <td className="py-0.5 font-mono">{c.sku}</td>
                    <td className="py-0.5">{c.nombre}</td>
                    <td className="py-0.5 text-right font-mono font-bold">
                      {Number(c.cantidadBase).toLocaleString('es-CO')} {c.unidad}
                    </td>
                    <td className="py-0.5 text-right font-mono">{formatoKg(c.pesoKg)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-6 grid grid-cols-3 gap-8 text-center text-[8.5pt]">
              {['Despachó (logística)', `Recibe la carga: ${r.conductor.nombre}`, 'Portería'].map((t) => (
                <p key={t} className="border-t border-black pt-0.5">
                  {t}
                </p>
              ))}
            </div>
          </section>

          <section className="mt-5">
            <h2 className="border-b border-black pb-0.5 text-[10.5pt] font-bold uppercase">Planilla de reparto · {r.entregasDetalle.length} entregas</h2>
            {r.entregasDetalle.map((e, i) => {
              const c = qr.get(e.salidaId);
              return (
                <div key={e.salidaId} className="mt-2 flex break-inside-avoid gap-3 border border-black p-2">
                  <div className="w-[30mm] shrink-0 text-center">
                    <p className="text-[16pt] font-bold leading-none">{i + 1}</p>
                    {c ? (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element -- data URL generada por el servidor */}
                        <img src={c.qr} alt={`Código de salida ${e.numero}`} className="mx-auto mt-1 size-[26mm] [image-rendering:pixelated]" />
                        <p className="break-all font-mono text-[6.5pt]">{c.codigo}</p>
                      </>
                    ) : (
                      <p className="mt-2 text-[7.5pt]">{e.porteria ? `Salió ${formatoFechaHora(e.porteria.en)}` : 'Sin QR'}</p>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="flex justify-between gap-2">
                      <span className="font-bold">{e.cliente}</span>
                      <span className="font-mono">
                        {e.numero} · {e.factura.documento}
                      </span>
                    </p>
                    {e.direccion ? (
                      <>
                        <p>
                          <span className="font-bold">{e.direccion.obra}</span> · {e.direccion.direccion}
                          {e.direccion.ciudad ? `, ${e.direccion.ciudad}` : ''} · {e.zona?.nombre ?? 'Sin zona'}
                        </p>
                        {(e.direccion.contacto || e.direccion.telefono) && <p>Recibe: {[e.direccion.contacto, e.direccion.telefono].filter(Boolean).join(' · ')}</p>}
                        {e.direccion.indicaciones && <p className="italic">{e.direccion.indicaciones}</p>}
                      </>
                    ) : (
                      <p className="font-bold">Sin dirección registrada: confirme con el cliente</p>
                    )}
                    <ul className="mt-1 columns-2 gap-4 text-[8.5pt]">
                      {e.productos.map((x) => (
                        <li key={x.sku}>
                          <span className="font-mono font-bold">{Number(x.cantidadBase).toLocaleString('es-CO')} {x.unidad}</span> {x.nombre}
                        </li>
                      ))}
                    </ul>
                    <p className="mt-1 text-[8pt]">
                      {formatoKg(e.pesoKg)} · {formatoM3(e.volumenM3)}
                    </p>
                  </div>
                  <div className="w-[52mm] shrink-0 border-l border-black pl-2 text-[7.5pt]">
                    <p className="font-bold uppercase">Recibí conforme</p>
                    <p className="mt-3 border-b border-neutral-500">Nombre</p>
                    <p className="mt-3 border-b border-neutral-500">Documento</p>
                    <p className="mt-5 border-b border-neutral-500">Firma</p>
                    <p className="mt-3 border-b border-neutral-500">Fecha y hora</p>
                  </div>
                </div>
              );
            })}
          </section>
          <p className="mt-3 text-center text-[7.5pt] text-neutral-600">
            Cada QR sirve una sola vez en portería. Lo no entregado regresa con el vehículo y sigue en custodia del cliente.
          </p>
        </article>
      </div>
    </>
  );
}