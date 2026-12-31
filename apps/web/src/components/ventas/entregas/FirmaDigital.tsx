'use client';

import { type PointerEvent as ReactPointerEvent, useRef, useState } from 'react';
import { Eraser } from 'lucide-react';
import { cn } from '@nohemi/ui';
import { ALTO_FIRMA, ANCHO_FIRMA, type Punto, puntosFirma, trazoSvg } from '@/lib/entregas';

interface Props {
  /** Path SVG de la firma, o '' mientras no hay suficiente trazo. */
  onCambio: (trazo: string) => void;
  error?: string | undefined;
  deshabilitada?: boolean;
}

/**
 * Recuadro de firma con mouse, lápiz o dedo (tableta de firma o pantalla táctil). Guarda el trazo
 * como un path SVG: liviano, sin imagen y fiel al imprimirse en el vale.
 */
export function FirmaDigital({ onCambio, error, deshabilitada = false }: Props) {
  const svg = useRef<SVGSVGElement>(null);
  // El ref lleva los trazos al instante (eventos de puntero); el estado solo repinta
  const actual = useRef<Punto[][]>([]);
  const [trazos, setTrazos] = useState<readonly Punto[][]>([]);
  const dibujando = useRef(false);

  const punto = (e: ReactPointerEvent<SVGSVGElement>): Punto => {
    const r = (svg.current as SVGSVGElement).getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * ANCHO_FIRMA, ((e.clientY - r.top) / r.height) * ALTO_FIRMA];
  };
  const pintar = (t: Punto[][]) => {
    actual.current = t;
    setTrazos(t);
  };

  const inicio = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (deshabilitada) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dibujando.current = true;
    pintar([...actual.current, [punto(e)]]);
  };
  const mover = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!dibujando.current) return;
    const p = punto(e);
    const t = actual.current;
    const ultimo = t[t.length - 1] ?? [];
    const previo = ultimo[ultimo.length - 1];
    // Descarta movimientos de menos de 1,5 unidades: menos puntos, el mismo trazo
    if (previo && Math.hypot(p[0] - previo[0], p[1] - previo[1]) < 1.5) return;
    pintar([...t.slice(0, -1), [...ultimo, p]]);
  };
  const fin = () => {
    if (!dibujando.current) return;
    dibujando.current = false;
    onCambio(puntosFirma(actual.current) >= 6 ? trazoSvg(actual.current) : '');
  };
  const borrar = () => {
    pintar([]);
    onCambio('');
  };

  const d = trazoSvg(trazos);
  return (
    <div>
      <div className="flex items-center justify-between">
        <span className="text-[12px] font-medium text-nh-text">Firma de quien retira</span>
        <button type="button" onClick={borrar} disabled={deshabilitada || trazos.length === 0} className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-nh-muted hover:bg-white/5 hover:text-nh-strong disabled:opacity-40">
          <Eraser size={12} aria-hidden /> Borrar
        </button>
      </div>
      <svg
        ref={svg}
        role="img"
        aria-label={trazos.length ? 'Firma capturada' : 'Recuadro para firmar'}
        viewBox={`0 0 ${ANCHO_FIRMA} ${ALTO_FIRMA}`}
        onPointerDown={inicio}
        onPointerMove={mover}
        onPointerUp={fin}
        onPointerCancel={fin}
        className={cn(
          'mt-1 aspect-8/3 w-full touch-none rounded-md border bg-white',
          error ? 'border-nh-danger' : 'border-nh-border',
          deshabilitada ? 'cursor-not-allowed opacity-50' : 'cursor-crosshair',
        )}
      >
        <line x1="24" x2={ANCHO_FIRMA - 24} y1={ALTO_FIRMA - 30} y2={ALTO_FIRMA - 30} stroke="#CBD5E1" strokeDasharray="4 4" />
        {d && <path d={d} fill="none" stroke="#0B214A" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />}
      </svg>
      {error && <p className="mt-1 text-[11px] text-nh-danger">{error}</p>}
    </div>
  );
}