'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { AlertTriangle, Barcode, Eye, Info, Printer, Trash2 } from 'lucide-react';
import { ProductoDetalle } from '@nohemi/contracts';
import { Alerta, Boton, Card, IconButton, Selector, cn } from '@nohemi/ui';
import { EtiquetaProducto } from '@/components/catalogo/EtiquetaProducto';
import { SelectorProducto } from '@/components/catalogo/SelectorProducto';
import { Migas } from '@/components/comun/Migas';
import { api } from '@/lib/api';
import { formatoCantidad } from '@/lib/catalogo';
import { codificar } from '@/lib/codigo-barras';
import { FORMATOS, type FormatoEtiqueta, type ItemEtiqueta, MAX_ETIQUETAS, guardarLote, paginas } from '@/lib/etiquetas';

interface Fila {
  readonly clave: string;
  readonly productoId: string;
  readonly sku: string;
  readonly nombre: string;
  readonly presentacion: string;
  /** Códigos disponibles para esta presentación (el SKU solo en la base). */
  readonly opciones: readonly string[];
  readonly codigo: string;
  readonly copias: string;
}

const th = 'px-2 py-2 text-left font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-middle first:pl-4 last:pr-4';
const copiasDe = (f: Fila) => Math.max(0, Math.min(MAX_ETIQUETAS, Number.parseInt(f.copias, 10) || 0));

/** Filas de un producto: una por presentación activa que tenga con qué leerse en el escáner. */
function filasDe(p: ProductoDetalle): { filas: Fila[]; sinCodigo: string[] } {
  const filas: Fila[] = [];
  const sinCodigo: string[] = [];
  for (const pr of p.presentaciones.filter((x) => x.estado === 'ACTIVO').sort((a, b) => Number(b.esBase) - Number(a.esBase) || Number(a.factor) - Number(b.factor))) {
    // El SKU se lee como la presentación base (lectura de escáner por SKU)
    const opciones = [...pr.codigos.map((c) => c.codigo), ...(pr.esBase ? [p.sku] : [])];
    const etiqueta = pr.esBase ? pr.unidad.codigo : `${pr.unidad.codigo} × ${formatoCantidad(pr.factor)} ${p.unidadBase.codigo}`;
    if (opciones.length === 0) {
      sinCodigo.push(etiqueta);
      continue;
    }
    filas.push({ clave: `${p.id}|${pr.id}`, productoId: p.id, sku: p.sku, nombre: p.nombre, presentacion: etiqueta, opciones, codigo: opciones[0] as string, copias: pr.esBase ? '1' : '0' });
  }
  return { filas, sinCodigo };
}

/** RF-05 · Etiquetas de código de barras imprimibles (adhesivos, hojas y góndola). */
export function PanelEtiquetas() {
  const parametros = useSearchParams();
  const [filas, setFilas] = useState<Fila[]>([]);
  const [formato, setFormato] = useState<FormatoEtiqueta>('CARTA_3X10');
  const [saltar, setSaltar] = useState('0');
  const [aviso, setAviso] = useState<{ tono: 'alerta' | 'peligro'; texto: string } | null>(null);
  const [cargando, setCargando] = useState(false);
  const precargado = useRef(false);

  const agregar = useCallback(async (productoId: string) => {
    setAviso(null);
    setCargando(true);
    try {
      const p = await api(`/catalogo/productos/${productoId}`, { esquema: ProductoDetalle });
      const { filas: nuevas, sinCodigo } = filasDe(p);
      setFilas((actuales) => (actuales.some((f) => f.productoId === p.id) ? actuales : [...actuales, ...nuevas]));
      if (nuevas.length === 0) setAviso({ tono: 'alerta', texto: `${p.sku} no tiene presentaciones activas con código.` });
      else if (sinCodigo.length) setAviso({ tono: 'alerta', texto: `${p.sku}: ${sinCodigo.join(', ')} sin código de barras (agrégueselo en la ficha para imprimirla).` });
    } catch (e) {
      setAviso({ tono: 'peligro', texto: e instanceof Error ? e.message : 'No fue posible cargar el producto' });
    }
    setCargando(false);
  }, []);

  // Desde la ficha: /inventario/etiquetas?producto=<id>
  useEffect(() => {
    const id = parametros.get('producto');
    if (id && !precargado.current) {
      precargado.current = true;
      void agregar(id);
    }
  }, [parametros, agregar]);

  const f = FORMATOS[formato];
  const items: ItemEtiqueta[] = useMemo(
    () => filas.filter((x) => copiasDe(x) > 0).map((x) => ({ productoId: x.productoId, sku: x.sku, nombre: x.nombre, presentacion: x.presentacion, codigo: x.codigo, copias: copiasDe(x) })),
    [filas],
  );
  const lote = { formato, saltar: Number.parseInt(saltar, 10) || 0, items };
  const totalEtiquetas = items.reduce((t, i) => t + i.copias, 0);
  const totalPaginas = paginas(lote).length;
  const porPagina = f.columnas * f.filas;
  const muestra = items[0] ?? null;

  const cambiar = (clave: string, parcial: Partial<Fila>) => setFilas((xs) => xs.map((x) => (x.clave === clave ? { ...x, ...parcial } : x)));

  const abrir = (auto: boolean) => {
    const clave = guardarLote(lote);
    if (!clave) return setAviso({ tono: 'peligro', texto: 'El navegador no permitió preparar la impresión (almacenamiento local bloqueado).' });
    window.open(`/imprimir/etiquetas?lote=${clave}${auto ? '&auto=1' : ''}`, '_blank');
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Inventario y Compras', href: '/inventario' }, { titulo: 'Etiquetas de código de barras' }]} />
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold text-nh-strong">Etiquetas de código de barras</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">Adhesivos para producto y rótulos de góndola con EAN/UPC o Code 128 (RF-05).</p>
        </div>
        <Boton variante="secundario" icono={<Eye size={15} />} disabled={totalEtiquetas === 0} onClick={() => abrir(false)}>
          Vista previa
        </Boton>
        <Boton icono={<Printer size={15} />} disabled={totalEtiquetas === 0} onClick={() => abrir(true)}>
          Imprimir {totalEtiquetas > 0 && `(${totalEtiquetas})`}
        </Boton>
      </header>

      {aviso && <Alerta tono={aviso.tono} icono={<AlertTriangle size={15} />}>{aviso.texto}</Alerta>}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Card
          icono={<Barcode size={20} strokeWidth={1.75} />}
          titulo="Productos a etiquetar"
          descripcion="Una fila por presentación con código. Copias en 0 = no se imprime."
        >
          <SelectorProducto etiqueta="Agregar producto" placeholder="Agregar producto: escanee o busque por SKU o nombre…" excluir={new Set(filas.map((x) => x.productoId))} onElegir={(p) => void agregar(p.id)} disabled={cargando} className="mb-3" />
          {filas.length === 0 && <p className="py-8 text-center text-[13px] text-nh-muted">Agregue productos para preparar sus etiquetas.</p>}
          {filas.length > 0 && (
            <div className="-mx-4 overflow-x-auto">
              <table className="w-full min-w-720px text-[12px] tabular-nums">
                <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                  <tr>
                    <th scope="col" className={th}>Producto</th>
                    <th scope="col" className={th}>Presentación</th>
                    <th scope="col" className={th}>Código</th>
                    <th scope="col" className={cn(th, 'w-24 text-right')}>Copias</th>
                    <th scope="col" className={th}><span className="sr-only">Acciones</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-nh-border">
                  {filas.map((x) => (
                    <tr key={x.clave} className={cn('text-nh-text', copiasDe(x) === 0 && 'opacity-55')}>
                      <td className={cn(td, 'max-w-280px')}>
                        <p className="font-mono font-semibold text-nh-strong">{x.sku}</p>
                        <p className="truncate text-[11px] text-nh-muted">{x.nombre}</p>
                      </td>
                      <td className={cn(td, 'whitespace-nowrap font-mono')}>{x.presentacion}</td>
                      <td className={td}>
                        {x.opciones.length > 1 ? (
                          <select
                            aria-label={`Código para ${x.sku} ${x.presentacion}`}
                            value={x.codigo}
                            onChange={(e) => cambiar(x.clave, { codigo: e.target.value })}
                            className="h-8 rounded-md border border-nh-border bg-nh-canvas px-2 font-mono text-[12px] text-nh-strong outline-none focus:border-nh-primary-bright"
                          >
                            {x.opciones.map((o) => (
                              <option key={o} value={o}>
                                {o} · {codificar(o)?.simbologia === 'CODE128' ? 'Code 128' : (codificar(o)?.simbologia ?? '')}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="font-mono">{x.codigo}</span>
                        )}
                      </td>
                      <td className={cn(td, 'text-right')}>
                        <input
                          aria-label={`Copias de ${x.sku} ${x.presentacion}`}
                          inputMode="numeric"
                          value={x.copias}
                          onChange={(e) => cambiar(x.clave, { copias: e.target.value.replace(/\D/g, '').slice(0, 4) })}
                          className="h-8 w-20 rounded-md border border-nh-border bg-nh-canvas px-2 text-right font-mono text-[13px] text-nh-strong outline-none focus:border-nh-primary-bright focus:ring-1 focus:ring-nh-primary-bright"
                        />
                      </td>
                      <td className={cn(td, 'text-right')}>
                        <IconButton etiqueta={`Quitar ${x.sku} ${x.presentacion}`} onClick={() => setFilas((xs) => xs.filter((y) => y.clave !== x.clave))} className="text-nh-muted hover:bg-white/5 hover:text-nh-danger">
                          <Trash2 size={15} />
                        </IconButton>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {totalEtiquetas >= MAX_ETIQUETAS && <p className="mt-2 text-[12px] text-nh-warning">Máximo {MAX_ETIQUETAS} etiquetas por impresión.</p>}
        </Card>

        <aside className="space-y-5 xl:sticky xl:top-4">
          <Card titulo="Formato">
            <div className="space-y-4">
              <Selector
                etiqueta="Tipo de etiqueta"
                opciones={(Object.keys(FORMATOS) as FormatoEtiqueta[]).map((k) => ({ valor: k, etiqueta: FORMATOS[k].nombre }))}
                value={formato}
                ayuda={f.descripcion}
                onChange={(e) => setFormato(e.target.value as FormatoEtiqueta)}
              />
              {porPagina > 1 && (
                <Selector
                  etiqueta="Empezar en la etiqueta"
                  ayuda="Para aprovechar una hoja ya usada en parte."
                  opciones={Array.from({ length: porPagina }, (_, i) => ({ valor: String(i), etiqueta: `N.º ${i + 1}${i === 0 ? ' (hoja nueva)' : ''}` }))}
                  value={String(Math.min(Number(saltar) || 0, porPagina - 1))}
                  onChange={(e) => setSaltar(e.target.value)}
                />
              )}
              <p className="text-[12px] text-nh-muted">
                <span className="font-mono text-nh-strong">{totalEtiquetas}</span> etiqueta{totalEtiquetas === 1 ? '' : 's'} ·{' '}
                <span className="font-mono text-nh-strong">{totalPaginas}</span> {formato === 'ROLLO_50X25' ? 'en el rollo' : `hoja${totalPaginas === 1 ? '' : 's'}`}
              </p>
            </div>
          </Card>
          <Card titulo="Muestra a tamaño real" descripcion={`${formatoCantidad(f.etiqueta.ancho)} × ${formatoCantidad(f.etiqueta.alto)} mm`}>
            {muestra ? (
              <div className="flex justify-center overflow-x-auto rounded bg-neutral-600 p-3">
                <div className="shrink-0 bg-white shadow" style={{ width: `${f.etiqueta.ancho}mm`, height: `${f.etiqueta.alto}mm` }}>
                  <EtiquetaProducto item={muestra} formato={f} />
                </div>
              </div>
            ) : (
              <p className="text-[12px] text-nh-muted">Aparece al agregar un producto con copias.</p>
            )}
            <p className="mt-3 flex gap-1.5 text-[11px] text-nh-muted">
              <Info size={13} className="mt-px shrink-0" aria-hidden />
              Imprima a escala 100 % (tamaño real). Los códigos EAN/UPC se imprimen como tales; SKU y códigos internos, en Code 128.
            </p>
          </Card>
        </aside>
      </div>
    </div>
  );
}