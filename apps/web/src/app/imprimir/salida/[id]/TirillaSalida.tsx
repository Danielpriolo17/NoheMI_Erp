'use client';

import { useEffect, useRef } from 'react';
import { ArrowLeft, Printer } from 'lucide-react';
import { ComprobanteSalida } from '@nohemi/contracts';
import { useRecurso } from '@/hooks/useRecurso';
import { formatoCantidad } from '@/lib/catalogo';
import { ESTADOS_SALIDA, TIPOS_SALIDA } from '@/lib/entregas';
import { formatoFechaHora } from '@/lib/inventario';

/**
 * CB-07 · Comprobante de salida (80 mm, sin precios): lo que el cliente lleva y el QR de un solo
 * uso que portería escanea. Una vez que la mercancía sale, el QR deja de imprimirse.
 */
export function TirillaSalida({ id }: { id: string }) {
  const c = useRecurso(`/entregas/salidas/${id}/comprobante`, ComprobanteSalida);
  const impreso = useRef(false);

  useEffect(() => {
    if (c.datos?.qr && !impreso.current) {
      impreso.current = true;
      const t = setTimeout(() => window.print(), 300);
      return () => clearTimeout(t);
    }
  }, [c.datos]);

  if (c.error) {
    return (
      <main className="mx-auto max-w-md p-10 text-center text-sm text-nh-text">
        <p>{c.error}</p>
        <a href="/ventas/alistamiento" className="mt-3 inline-block text-nh-primary-bright hover:underline">
          Volver al alistamiento
        </a>
      </main>
    );
  }
  if (!c.datos) return null;
  const s = c.datos;

  return (
    <>
      <style>{'@page { size: 80mm auto; margin: 3mm 4mm; }'}</style>
      <header className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-nh-border bg-nh-surface px-4 py-2 text-[13px] text-nh-text print:hidden">
        <a href="/ventas/alistamiento" className="inline-flex items-center gap-1.5 text-nh-muted hover:text-nh-strong">
          <ArrowLeft size={15} /> Alistamiento
        </a>
        <span className="font-semibold text-nh-strong">Comprobante de salida</span>
        <span className="font-mono text-nh-muted">{s.numero}</span>
        {!s.qr && (
          <span className="text-nh-warning">
            {s.porteria
              ? 'Ya salió por portería: el código no se vuelve a imprimir'
              : s.tipo === 'DOMICILIO'
                ? 'Domicilio: el código de salida va en el manifiesto de su ruta'
                : `Estado: ${ESTADOS_SALIDA[s.estado].etiqueta}`}
          </span>
        )}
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
            <p>{s.bodega}</p>
            <p className="mt-1 border-y border-dashed border-black py-1 text-[10pt] font-bold uppercase tracking-wider">Orden de salida</p>
            <p className="mt-1 text-[12pt] font-bold">{s.numero}</p>
            <p>{TIPOS_SALIDA[s.tipo]}</p>
          </header>

          {s.qr && s.codigo ? (
            <div className="mt-2 flex flex-col items-center">
              {/* eslint-disable-next-line @next/next/no-img-element -- data URL generada por el servidor */}
              <img src={s.qr} alt={`Código de salida ${s.numero}`} className="size-[40mm] [image-rendering:pixelated]" />
              <p className="mt-1 break-all text-center text-[7.5pt]">{s.codigo}</p>
              <p className="text-center text-[7.5pt] font-bold">Válido para una sola salida</p>
            </div>
          ) : (
            <p className="my-3 border border-black py-2 text-center font-bold uppercase">{s.porteria ? `Salió ${formatoFechaHora(s.porteria.en)}` : ESTADOS_SALIDA[s.estado].etiqueta}</p>
          )}

          <dl className="mt-2 space-y-0.5">
            <div className="flex justify-between gap-2">
              <dt>Factura</dt>
              <dd>{s.factura.documento}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>Fecha</dt>
              <dd>{formatoFechaHora(s.factura.fechaEmision)}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>Cliente</dt>
              <dd className="truncate text-right">{s.cliente.razonSocial}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>Doc.</dt>
              <dd>{s.cliente.identificacion}</dd>
            </div>
            {s.alistamiento && (
              <div className="flex justify-between gap-2">
                <dt>Alistó</dt>
                <dd>{s.alistamiento}</dd>
              </div>
            )}
            {s.vale && (
              <>
                <div className="flex justify-between gap-2">
                  <dt>Vale</dt>
                  <dd>{s.vale.numero}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt>Retira</dt>
                  <dd className="truncate text-right">
                    {s.vale.persona} {s.vale.identificacion}
                  </dd>
                </div>
              </>
            )}
          </dl>

          <table className="mt-2 w-full border-t border-dashed border-black">
            <tbody>
              {s.lineas.map((l) => (
                <tr key={l.sku} className="align-top">
                  <td className="py-0.5 pr-1">
                    <span className="block">{l.nombre}</span>
                    <span className="block text-[7.5pt]">{l.sku}</span>
                  </td>
                  <td className="whitespace-nowrap py-0.5 text-right font-bold">
                    {formatoCantidad(l.cantidadBase)} {l.unidad}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 border-t border-dashed border-black pt-1 text-center text-[7.5pt]">Presente este comprobante en portería. Revise su mercancía antes de salir.</p>
        </article>
      </div>
    </>
  );
}