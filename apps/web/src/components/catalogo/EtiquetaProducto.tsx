import type { DefinicionFormato, ItemEtiqueta } from '@/lib/etiquetas';
import { CodigoBarrasSvg } from './CodigoBarrasSvg';

/** Contenido de una etiqueta a tamaño real (mm y pt): nombre, SKU, presentación y código. */
export function EtiquetaProducto({ item, formato }: { item: ItemEtiqueta; formato: DefinicionFormato }) {
  const { estilo, etiqueta } = formato;
  const util = etiqueta.ancho - estilo.relleno * 2;
  return (
    <div
      className="flex h-full flex-col overflow-hidden text-black"
      style={{ padding: `${estilo.relleno * 0.7}mm ${estilo.relleno}mm` }}
    >
      <p className="line-clamp-2 font-semibold leading-[1.15]" style={{ fontSize: `${estilo.nombrePt}pt` }}>
        {item.nombre}
      </p>
      <p className="mt-[0.4mm] flex justify-between gap-[1mm] font-mono leading-none" style={{ fontSize: `${estilo.detallePt}pt` }}>
        <span className="truncate font-semibold">{item.sku}</span>
        <span className="shrink-0">{item.presentacion}</span>
      </p>
      <div className="mt-auto flex justify-center">
        <CodigoBarrasSvg codigo={item.codigo} altoMm={estilo.barrasMm} anchoMm={util} textoPt={estilo.textoBarrasPt} />
      </div>
    </div>
  );
}