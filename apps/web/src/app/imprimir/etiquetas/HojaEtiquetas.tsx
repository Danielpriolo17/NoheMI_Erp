'use client';

import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, Printer } from 'lucide-react';
import { EtiquetaProducto } from '@/components/catalogo/EtiquetaProducto';
import { FORMATOS, type LoteEtiquetas, leerLote, paginas } from '@/lib/etiquetas';

/** Hojas de etiquetas a tamaño real; la barra superior no se imprime. */
export function HojaEtiquetas() {
  const clave = useSearchParams().get('lote');
  const [lote, setLote] = useState<LoteEtiquetas | null | undefined>(undefined);

  useEffect(() => {
    setLote(clave ? leerLote(clave) : null);
  }, [clave]);

  const hojas = useMemo(() => (lote ? paginas(lote) : []), [lote]);
  const total = useMemo(() => hojas.flat().filter(Boolean).length, [hojas]);

  // Impresión automática cuando el diseñador la pide, una vez cargadas las fuentes
  useEffect(() => {
    if (!lote || hojas.length === 0 || new URLSearchParams(window.location.search).get('auto') !== '1') return;
    let cancelado = false;
    void document.fonts.ready.then(() => !cancelado && setTimeout(() => window.print(), 150));
    return () => {
      cancelado = true;
    };
  }, [lote, hojas.length]);

  if (lote === undefined) return null;
  if (!lote || hojas.length === 0) {
    return (
      <main className="mx-auto max-w-md p-10 text-center text-sm text-nh-text">
        <p>No hay etiquetas para imprimir. Prepárelas de nuevo desde Inventario.</p>
        <a href="/inventario/etiquetas" className="mt-3 inline-block text-nh-primary-bright hover:underline">
          Ir a etiquetas
        </a>
      </main>
    );
  }

  const f = FORMATOS[lote.formato];
  return (
    <>
      {/* El tamaño de página lo fija el formato: el diálogo de impresión debe usar «Tamaño real / 100 %» */}
      <style>{`@page { size: ${f.pagina.ancho}mm ${f.pagina.alto}mm; margin: 0; }`}</style>
      <header className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-nh-border bg-nh-surface px-4 py-2 text-[13px] text-nh-text print:hidden">
        <a href="/inventario/etiquetas" className="inline-flex items-center gap-1.5 text-nh-muted hover:text-nh-strong">
          <ArrowLeft size={15} /> Volver
        </a>
        <span className="font-semibold text-nh-strong">{f.nombre}</span>
        <span className="text-nh-muted">
          {total} etiqueta{total === 1 ? '' : 's'} · {hojas.length} página{hojas.length === 1 ? '' : 's'}
        </span>
        <span className="hidden text-[12px] text-nh-muted lg:inline">En el diálogo de impresión elija escala 100 % (tamaño real) y sin márgenes.</span>
        <button
          type="button"
          onClick={() => window.print()}
          className="ml-auto inline-flex h-8 items-center gap-2 rounded-md bg-nh-primary px-3 font-medium text-white hover:bg-nh-primary-bright"
        >
          <Printer size={15} /> Imprimir
        </button>
      </header>
      <main className="flex flex-col items-center gap-6 bg-neutral-700 py-6 print:block print:bg-white print:p-0">
        {hojas.map((hoja, n) => (
          <section
            key={n}
            aria-label={`Página ${n + 1}`}
            className="relative shrink-0 overflow-hidden bg-white shadow-xl print:shadow-none break-after:page last:break-after:auto"
            style={{ width: `${f.pagina.ancho}mm`, height: `${f.pagina.alto}mm` }}
          >
            <div
              className="absolute grid"
              style={{
                top: `${f.margen.superior}mm`,
                left: `${f.margen.izquierdo}mm`,
                gridTemplateColumns: `repeat(${f.columnas}, ${f.etiqueta.ancho}mm)`,
                gridAutoRows: `${f.etiqueta.alto}mm`,
                columnGap: `${f.separacion.horizontal}mm`,
                rowGap: `${f.separacion.vertical}mm`,
              }}
            >
              {hoja.map((item, i) =>
                item ? (
                  <div key={i} className={f.columnas > 1 ? 'outline outline-0.1mm outline-dashed outline-neutral-300 print:outline-none' : undefined}>
                    <EtiquetaProducto item={item} formato={f} />
                  </div>
                ) : (
                  <div key={i} aria-hidden />
                ),
              )}
            </div>
          </section>
        ))}
      </main>
    </>
  );
}