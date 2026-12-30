'use client';

import { useEffect, useRef } from 'react';
import { Printer } from 'lucide-react';
import { FacturaDetalle } from '@nohemi/contracts';
import { useRecurso } from '@/hooks/useRecurso';
import { formatoCantidad } from '@/lib/catalogo';
import { formatoPesos } from '@/lib/formato';
import { formatoFechaHora } from '@/lib/inventario';
import { ETIQUETA_MEDIO } from '@/lib/pos';

const MODALIDAD = { INMEDIATA: 'Entrega inmediata', DOMICILIO: 'Despacho a domicilio', PARCIAL: 'Entrega parcial (saldo en custodia)' } as const;
const fila = 'flex justify-between gap-2';

/**
 * RF-14 · Tirilla POS de 80 mm (área útil de 72 mm): encabezado del documento, detalle, IVA por
 * tarifa, pagos con vueltos, crédito y órdenes de alistamiento. Se imprime sola al abrirla.
 */
export function TirillaFactura({ id }: { id: string }) {
  const f = useRecurso(`/caja/facturas/${id}`, FacturaDetalle);
  const impresa = useRef(false);

  useEffect(() => {
    if (f.datos && !impresa.current) {
      impresa.current = true;
      const t = setTimeout(() => window.print(), 300);
      return () => clearTimeout(t);
    }
  }, [f.datos]);

  if (f.error) return <main className="p-10 text-center text-sm text-nh-text">{f.error}</main>;
  if (!f.datos) return null;
  const d = f.datos;

  return (
    <>
      <style>{'@page { size: 80mm auto; margin: 3mm 4mm; }'}</style>
      <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-nh-border bg-nh-surface px-4 py-2 text-[13px] text-nh-text print:hidden">
        <span className="font-semibold text-nh-strong">Tirilla</span>
        <span className="font-mono text-nh-muted">{d.documento}</span>
        <span className="text-nh-muted">Cierre esta pestaña al terminar.</span>
        <button type="button" onClick={() => window.print()} className="ml-auto inline-flex h-8 items-center gap-2 rounded-md bg-nh-primary px-3 font-medium text-white hover:bg-nh-primary-bright">
          <Printer size={15} /> Imprimir
        </button>
      </header>

      <div className="bg-neutral-500/30 py-6 print:bg-transparent print:py-0">
        <article className="mx-auto w-[72mm] bg-white px-[2mm] py-[3mm] font-mono text-[8.5pt] leading-tight text-black shadow-xl print:w-auto print:p-0 print:shadow-none [font-variant-numeric:tabular-nums]">
          <header className="text-center">
            <p className="text-[11pt] font-bold">NoheMI · Ferretería</p>
            <p>{d.sucursal}</p>
            <p className="mt-1 border-y border-dashed border-black py-1 font-bold uppercase">
              {d.tipo === 'POS' ? 'Documento equivalente POS electrónico' : 'Factura electrónica de venta'}
            </p>
            <p className="text-[11pt] font-bold">{d.documento}</p>
            {d.estado === 'ANULADA' && <p className="font-bold">*** ANULADA ***</p>}
          </header>

          <dl className="mt-2 space-y-0.5">
            <div className={fila}>
              <dt>Fecha</dt>
              <dd>{formatoFechaHora(d.fechaEmision)}</dd>
            </div>
            <div className={fila}>
              <dt>Caja</dt>
              <dd>
                {d.terminal} · {d.cajero}
              </dd>
            </div>
            {d.vendedor && d.vendedor !== d.cajero && (
              <div className={fila}>
                <dt>Vendedor</dt>
                <dd className="truncate">{d.vendedor}</dd>
              </div>
            )}
            <div className={fila}>
              <dt>Cliente</dt>
              <dd className="truncate text-right">{d.cliente.razonSocial}</dd>
            </div>
            <div className={fila}>
              <dt>{d.cliente.consumidorFinal ? 'C.C.' : 'NIT/C.C.'}</dt>
              <dd>{d.cliente.identificacion}</dd>
            </div>
            {d.preventa && (
              <div className={fila}>
                <dt>Ticket</dt>
                <dd>{d.preventa}</dd>
              </div>
            )}
          </dl>

          <table className="mt-2 w-full border-t border-dashed border-black">
            <tbody>
              {d.lineas.map((l) =>
                l.esComponente ? (
                  <tr key={l.linea}>
                    <td colSpan={2} className="pl-3 text-[7.5pt]">
                      · {formatoCantidad(l.cantidad)} {l.unidad} {l.nombre}
                    </td>
                  </tr>
                ) : (
                  <tr key={l.linea} className="align-top">
                    <td className="py-0.5 pr-1">
                      <span className="block">{l.nombre}</span>
                      <span className="block text-[7.5pt]">
                        {formatoCantidad(l.cantidad)} {l.unidad} × {formatoPesos(l.precioUnitarioConIva)}
                        {Number(l.descuentoPct) > 0 ? ` (−${Number(l.descuentoPct)} %)` : ''}
                      </span>
                    </td>
                    <td className="whitespace-nowrap py-0.5 text-right">{formatoPesos(l.total)}</td>
                  </tr>
                ),
              )}
            </tbody>
          </table>

          <dl className="mt-1 border-t border-dashed border-black pt-1">
            <div className={fila}>
              <dt>Subtotal</dt>
              <dd>{formatoPesos(d.subtotal)}</dd>
            </div>
            {d.ivaPorTarifa.map((t) => (
              <div key={t.tarifa} className={fila}>
                <dt>
                  IVA {Number(t.tarifa)} % s/ {formatoPesos(t.base)}
                </dt>
                <dd>{formatoPesos(t.iva)}</dd>
              </div>
            ))}
            <div className={`${fila} text-[11pt] font-bold`}>
              <dt>TOTAL</dt>
              <dd>{formatoPesos(d.total)}</dd>
            </div>
          </dl>

          <dl className="mt-1 border-t border-dashed border-black pt-1">
            {d.pagos.map((p, i) => (
              <div key={i} className={fila}>
                <dt>
                  {ETIQUETA_MEDIO[p.medio]}
                  {p.numeroAprobacion ? ` apr. ${p.numeroAprobacion}` : ''}
                  {p.referencia ? ` ${p.banco ?? ''} ${p.referencia}` : ''}
                </dt>
                <dd>{formatoPesos(p.recibido ?? p.valor)}</dd>
              </div>
            ))}
            {Number(d.cambio) > 0 && (
              <div className={`${fila} font-bold`}>
                <dt>Vueltos</dt>
                <dd>{formatoPesos(d.cambio)}</dd>
              </div>
            )}
            {d.credito && <p className="mt-1">Crédito {formatoPesos(d.credito.valor)} · vence {d.credito.vence}</p>}
          </dl>

          <div className="mt-1 border-t border-dashed border-black pt-1">
            <p>{MODALIDAD[d.modalidad]}</p>
            {d.direccion && <p>{d.direccion}</p>}
            {d.alistamientos.map((a) => (
              <p key={a.numero}>
                Retire en {a.bodega}: orden {a.numero}
              </p>
            ))}
          </div>

          {d.resolucion && (
            <p className="mt-2 text-center text-[7pt]">
              Resolución DIAN {d.resolucion.numero} del {d.resolucion.vigenteDesde}, del {d.resolucion.desde} al {d.resolucion.hasta}, vigente hasta {d.resolucion.vigenteHasta}.
            </p>
          )}
          <p className="mt-1 text-center text-[7pt]">Estado ante el ente tributario: {d.estadoFiscal.toLowerCase()}</p>
          <p className="mt-2 text-center">¡Gracias por su compra!</p>
        </article>
      </div>
    </>
  );
}