'use client';

import { ArrowLeft, Printer } from 'lucide-react';
import { ConteoDetalle, NOMBRES_MOTIVO_DIFERENCIA } from '@nohemi/contracts';
import { useRecurso } from '@/hooks/useRecurso';
import { formatoPorcentaje } from '@/lib/catalogo';
import { formatoPesos } from '@/lib/formato';
import { formatoCantidadInv, formatoCosto, formatoFechaHora } from '@/lib/inventario';

/**
 * RF-11 · Comprobante contable del ajuste por toma física: diferencias valorizadas al costo con
 * que entraron o salieron del Kardex y su asiento (inventario contra gasto por faltantes e
 * ingreso por sobrantes), con las cuentas del parámetro contabilidad.cuentas_ajuste_inventario.
 */
export function ComprobanteAjuste({ id }: { id: string }) {
  const conteo = useRecurso(`/inventario/conteos/${id}`, ConteoDetalle);
  const volver = `/inventario/conteos/${id}`;
  const c = conteo.datos;
  const error = conteo.error ?? (c && c.estado !== 'APROBADO' ? 'El comprobante existe cuando el conteo está aprobado.' : c && c.valorNeto == null ? 'Su rol no ve costos: el comprobante lo imprime contabilidad o gerencia.' : null);
  if (error) {
    return (
      <main className="mx-auto max-w-md p-10 text-center text-sm text-nh-text">
        <p>{error}</p>
        <a href={volver} className="mt-3 inline-block text-nh-primary-bright hover:underline">
          Volver al conteo
        </a>
      </main>
    );
  }
  if (!c) return null;
  const lineas = c.lineasDetalle.filter((l) => l.valorDiferencia != null && Number(l.valorDiferencia) !== 0);
  const faltantes = Number(c.valorFaltantes ?? 0);
  const sobrantes = Number(c.valorSobrantes ?? 0);
  const asiento = [
    ...(faltantes ? [{ cuenta: c.cuentas.faltantes, nombre: 'Faltantes de inventario (gasto)', debito: faltantes, credito: 0 }] : []),
    ...(sobrantes ? [{ cuenta: c.cuentas.inventario, nombre: 'Inventario de mercancías · sobrantes', debito: sobrantes, credito: 0 }] : []),
    ...(faltantes ? [{ cuenta: c.cuentas.inventario, nombre: 'Inventario de mercancías · faltantes', debito: 0, credito: faltantes }] : []),
    ...(sobrantes ? [{ cuenta: c.cuentas.sobrantes, nombre: 'Sobrantes de inventario (ingreso)', debito: 0, credito: sobrantes }] : []),
  ];
  const dato = 'text-[8.5pt] uppercase tracking-wider text-neutral-500';
  const num = 'whitespace-nowrap py-1 text-right font-mono';

  return (
    <>
      <style>{'@page { size: letter; margin: 14mm 12mm; }'}</style>
      <header className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-nh-border bg-nh-surface px-4 py-2 text-[13px] text-nh-text print:hidden">
        <a href={volver} className="inline-flex items-center gap-1.5 text-nh-muted hover:text-nh-strong">
          <ArrowLeft size={15} /> Volver
        </a>
        <span className="font-semibold text-nh-strong">Comprobante de ajuste</span>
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
        <article className="mx-auto w-[216mm] max-w-full bg-white px-[12mm] py-[14mm] text-[10pt] leading-snug text-neutral-900 shadow-xl print:w-auto print:p-0 print:shadow-none [font-variant-numeric:tabular-nums]">
          <header className="flex items-start justify-between gap-6 border-b-2 border-neutral-900 pb-3">
            <div>
              <p className="text-[15pt] font-bold tracking-tight">NoheMI · Ferretería y materiales</p>
              <p className="text-[9pt] text-neutral-600">Comprobante contable de ajuste por toma física</p>
            </div>
            <div className="text-right">
              <p className="text-[9pt] uppercase tracking-wider text-neutral-600">Conteo</p>
              <p className="font-mono text-[15pt] font-bold">{c.numero}</p>
              <p className="font-mono text-[9pt]">{c.ajustes.map((a) => a.numero).join(' · ') || 'Sin ajustes'}</p>
            </div>
          </header>

          <section className="mt-3 grid grid-cols-3 gap-4 text-[9.5pt]">
            <div>
              <p className={dato}>Bodega</p>
              <p className="font-semibold">{c.bodega.nombre}</p>
              <p>{c.bodega.sucursal}</p>
            </div>
            <div>
              <p className={dato}>Corte y aprobación</p>
              <p className="font-mono">{formatoFechaHora(c.corteEn)}</p>
              <p className="font-mono">{c.aprobadoEn ? formatoFechaHora(c.aprobadoEn) : '—'}</p>
            </div>
            <div>
              <p className={dato}>Exactitud (IRA)</p>
              <p className="font-mono text-[12pt] font-semibold">{c.ira === null ? '—' : formatoPorcentaje(c.ira)}</p>
            </div>
          </section>

          <p className="mt-4 text-[8.5pt] font-semibold uppercase tracking-wider">Diferencias valorizadas</p>
          <table className="mt-1 w-full border-collapse text-[9pt]">
            <thead>
              <tr className="border-y border-neutral-900 text-left text-[7.5pt] uppercase tracking-wider">
                <th className="py-1 pr-2 font-semibold">Producto</th>
                <th className="py-1 pr-2 font-semibold">Motivo</th>
                <th className="py-1 pr-2 text-right font-semibold">Diferencia</th>
                <th className="py-1 pr-2 text-right font-semibold">Costo unit.</th>
                <th className="py-1 text-right font-semibold">Valor</th>
              </tr>
            </thead>
            <tbody>
              {lineas.map((l) => (
                <tr key={l.id} className="border-b border-neutral-300 align-top break-inside:avoid">
                  <td className="py-1 pr-2">
                    <span className="font-semibold">{l.producto.nombre}</span>
                    <span className="block font-mono text-[8pt] text-neutral-600">SKU {l.producto.sku}</span>
                  </td>
                  <td className="py-1 pr-2">{l.motivo ? NOMBRES_MOTIVO_DIFERENCIA[l.motivo] : '—'}</td>
                  <td className={`${num} pr-2`}>
                    {Number(l.diferencia) > 0 ? '+' : ''}
                    {formatoCantidadInv(l.diferencia ?? 0)} {l.producto.unidadBase}
                  </td>
                  <td className={`${num} pr-2`}>{formatoCosto(l.costoUnitario ?? 0)}</td>
                  <td className={num}>{formatoPesos(l.valorDiferencia ?? 0)}</td>
                </tr>
              ))}
              {lineas.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-3 text-center text-neutral-600">
                    Sin diferencias: el físico coincidió con el sistema.
                  </td>
                </tr>
              )}
            </tbody>
          </table>

          <p className="mt-5 text-[8.5pt] font-semibold uppercase tracking-wider">Asiento contable</p>
          <table className="mt-1 w-full border-collapse text-[9pt]">
            <thead>
              <tr className="border-y border-neutral-900 text-left text-[7.5pt] uppercase tracking-wider">
                <th className="py-1 pr-2 font-semibold">Cuenta</th>
                <th className="py-1 pr-2 font-semibold">Concepto</th>
                <th className="py-1 pr-2 text-right font-semibold">Débito</th>
                <th className="py-1 text-right font-semibold">Crédito</th>
              </tr>
            </thead>
            <tbody>
              {asiento.map((a) => (
                <tr key={`${a.cuenta}-${a.nombre}`} className="border-b border-neutral-300">
                  <td className="py-1 pr-2 font-mono">{a.cuenta}</td>
                  <td className="py-1 pr-2">{a.nombre}</td>
                  <td className={`${num} pr-2`}>{a.debito ? formatoPesos(a.debito) : ''}</td>
                  <td className={num}>{a.credito ? formatoPesos(a.credito) : ''}</td>
                </tr>
              ))}
              <tr className="border-t-2 border-neutral-900 font-semibold">
                <td className="py-1 pr-2" colSpan={2}>
                  Sumas iguales
                </td>
                <td className={`${num} pr-2`}>{formatoPesos(faltantes + sobrantes)}</td>
                <td className={num}>{formatoPesos(faltantes + sobrantes)}</td>
              </tr>
            </tbody>
          </table>
          <p className="mt-2 text-[8pt] text-neutral-600">
            Cuentas del parámetro «contabilidad.cuentas_ajuste_inventario»: valídelas con su contador. Justificación: {c.justificacion ?? '—'}
          </p>

          <footer className="mt-14 grid grid-cols-3 gap-8 text-center text-[8.5pt] text-neutral-600 break-inside:avoid">
            {[
              ['Elaboró (cerró el conteo)', c.terminadoPor?.nombre ?? ''],
              ['Aprobó', c.aprobadoPor?.nombre ?? ''],
              ['Revisó contabilidad', 'Nombre y firma'],
            ].map(([rol, nombre]) => (
              <div key={rol}>
                <div className="mb-1 border-b border-neutral-900 pt-10" />
                <p className="font-semibold text-neutral-900">{rol}</p>
                <p>{nombre}</p>
              </div>
            ))}
          </footer>
        </article>
      </div>
    </>
  );
}