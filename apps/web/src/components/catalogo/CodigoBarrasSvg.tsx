import { useMemo } from 'react';
import { codificar } from '@/lib/codigo-barras';

interface Props {
  codigo: string;
  /** Alto de las barras en mm (sin el texto). */
  altoMm: number;
  /** Ancho total en mm, zonas de silencio incluidas. */
  anchoMm: number;
  /** Tamaño del texto legible en pt (0 = sin texto). */
  textoPt?: number;
  className?: string;
}

const MM_POR_PT = 0.3528;

/**
 * Código de barras vectorial (SVG) en milímetros reales para imprimir: barras contiguas
 * agrupadas en un solo rectángulo y sin suavizado, para que el escáner las lea limpias.
 */
export function CodigoBarrasSvg({ codigo, altoMm, anchoMm, textoPt = 7, className }: Props) {
  const c = useMemo(() => codificar(codigo), [codigo]);
  if (!c) return <span className="text-[8pt] text-red-700">Código no imprimible</span>;

  const modulo = anchoMm / c.modulos.length;
  // Las guardas EAN bajan un poco más que las barras de datos
  const extraGuarda = c.guardas.size > 0 ? altoMm * 0.08 : 0;
  const altoTexto = textoPt > 0 ? textoPt * MM_POR_PT * 1.2 : 0;
  const alto = altoMm + extraGuarda + altoTexto;
  const barras: { inicio: number; modulos: number; guarda: boolean }[] = [];
  c.modulos.forEach((negra, i) => {
    if (!negra) return;
    const guarda = c.guardas.has(i);
    const ultima = barras.at(-1);
    if (ultima && ultima.inicio + ultima.modulos === i && ultima.guarda === guarda) ultima.modulos += 1;
    else barras.push({ inicio: i, modulos: 1, guarda });
  });

  return (
    <svg
      viewBox={`0 0 ${anchoMm} ${alto}`}
      width={`${anchoMm}mm`}
      height={`${alto}mm`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={`Código de barras ${c.texto}`}
      className={className}
    >
      <rect x={0} y={0} width={anchoMm} height={alto} fill="#fff" />
      {barras.map((b) => (
        <rect key={b.inicio} x={b.inicio * modulo} y={0} width={b.modulos * modulo} height={altoMm + (b.guarda ? extraGuarda : 0)} fill="#000" />
      ))}
      {textoPt > 0 && (
        <text
          x={anchoMm / 2}
          y={alto - altoTexto * 0.18}
          textAnchor="middle"
          fontFamily="'JetBrains Mono Variable', ui-monospace, monospace"
          fontSize={textoPt * MM_POR_PT}
          letterSpacing={textoPt * MM_POR_PT * 0.08}
          fill="#000"
        >
          {c.texto}
        </text>
      )}
    </svg>
  );
}