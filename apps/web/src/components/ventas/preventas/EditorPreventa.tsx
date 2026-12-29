'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, KeyRound, ReceiptText, Scissors, ShoppingCart, Trash2, UserRound } from 'lucide-react';
import {
  type ClienteResumen, DatosPreventa, Liquidacion, OpcionesPreventa, PreventaCreada, ProductoDetalle, SolicitudLiquidacion, contextoDescuentosVenta,
} from '@nohemi/contracts';
import { Alerta, AreaTexto, Boton, Card, IconButton, Kbd, KpiRow, Selector, cn } from '@nohemi/ui';
import { SelectorProducto } from '@/components/catalogo/SelectorProducto';
import { SelectorCliente } from '@/components/ventas/clientes/SelectorCliente';
import { useAtajos } from '@/hooks/UseAtajos';
import { useDiferido } from '@/hooks/useDiferido';
import { useRecurso } from '@/hooks/useRecurso';
import { ErrorApi, api } from '@/lib/api';
import { etiquetaCombo } from '@/lib/atajos';
import { useAutorizacionSupervisor } from '@/lib/autorizacion/AutorizacionProvider';
import { formatoCantidad, formatoPorcentaje } from '@/lib/catalogo';
import { normalizarNumero } from '@/lib/compras';
import { formatoPesos } from '@/lib/formato';
import { erroresDeApi } from '@/lib/formularios';

const th = 'px-2 py-2 text-left font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-top first:pl-4 last:pr-4';
const entrada = 'h-8 w-full rounded border border-nh-border bg-nh-canvas px-2 text-right font-mono text-[12px] text-nh-strong outline-none focus:border-nh-primary-bright';
const selector = 'h-8 w-full rounded border border-nh-border bg-nh-canvas px-1 text-[12px] text-nh-strong outline-none focus:border-nh-primary-bright';
const GENERAR = 'f9';

interface Linea {
  clave: string;
  sku: string;
  nombre: string;
  presentaciones: { id: string; unidad: string; factor: string }[];
  productoUnidadId: string;
  cantidad: string;
  descuento: string;
  bodegaId: string;
}

/**
 * RF-14a · Preventa de mostrador: el vendedor escanea o busca los productos, ajusta cantidades y
 * genera el ticket que el cliente lleva a la caja. Los precios se liquidan en vivo con la lista del
 * cliente (o la de mostrador); un descuento por encima del libre pide al supervisor en el momento.
 */
export function EditorPreventa() {
  const router = useRouter();
  const solicitarAutorizacion = useAutorizacionSupervisor();
  const opciones = useRecurso('/ventas/preventas/opciones', OpcionesPreventa);
  const [cliente, setCliente] = useState<ClienteResumen | null>(null);
  const [sucursalId, setSucursalId] = useState('');
  const [observaciones, setObservaciones] = useState('');
  const [lineas, setLineas] = useState<Linea[]>([]);
  const [resultado, setResultado] = useState<Liquidacion | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [skuConError, setSkuConError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const cantidades = useRef(new Map<string, HTMLInputElement>());

  useEffect(() => {
    if (!sucursalId && opciones.datos?.sucursalPredeterminada) setSucursalId(opciones.datos.sucursalPredeterminada);
  }, [opciones.datos, sucursalId]);

  const sede = opciones.datos?.sucursales.find((x) => x.id === sucursalId);
  const variasBodegas = (sede?.bodegas.length ?? 0) > 1;

  const solicitud = useMemo(
    () =>
      SolicitudLiquidacion.safeParse({
        listaPrecioId: null,
        clienteId: cliente?.id ?? null,
        lineas: lineas.map((l) => ({ productoUnidadId: l.productoUnidadId, cantidad: normalizarNumero(l.cantidad), descuentoManualPct: l.descuento.replace(',', '.') || '0' })),
      }),
    [lineas, cliente],
  );
  const diferida = useDiferido(solicitud.success ? JSON.stringify(solicitud.data) : '');
  useEffect(() => {
    if (!diferida) {
      if (lineas.length === 0) setResultado(null);
      return;
    }
    let vigente = true;
    api('/ventas/precios/liquidar', { metodo: 'POST', cuerpo: JSON.parse(diferida), esquema: Liquidacion })
      .then((r) => vigente && (setResultado(r), setError(null)))
      .catch((e) => vigente && setError(erroresDeApi(e).general ?? 'No fue posible liquidar'));
    return () => {
      vigente = false;
    };
  }, [diferida, lineas.length]);

  const agregar = async (productoId: string) => {
    try {
      const p = await api(`/catalogo/productos/${productoId}`, { esquema: ProductoDetalle });
      const venta = p.presentaciones
        .filter((x) => x.esVenta && x.estado === 'ACTIVO')
        .map((x) => ({ id: x.id, unidad: x.unidad.codigo, factor: x.factor, predeterminada: x.predeterminadaVenta }));
      const predet = venta.find((x) => x.predeterminada) ?? venta[0];
      if (!predet) {
        setError(`${p.sku} no tiene presentaciones de venta`);
        return;
      }
      setError(null);
      const existente = lineas.find((l) => l.productoUnidadId === predet.id);
      if (existente) {
        // Escanear de nuevo el mismo producto suma una unidad
        const n = Number(normalizarNumero(existente.cantidad)) || 0;
        cambiar(existente.clave, { cantidad: String(n + 1) });
        return;
      }
      const clave = `${p.id}-${Date.now()}`;
      setLineas((ls) => [...ls, { clave, sku: p.sku, nombre: p.nombre, presentaciones: venta, productoUnidadId: predet.id, cantidad: '1', descuento: '0', bodegaId: '' }]);
    } catch (e) {
      setError(erroresDeApi(e).general ?? 'No fue posible cargar el producto');
    }
  };
  const cambiar = (clave: string, cambio: Partial<Linea>) => setLineas((ls) => ls.map((l) => (l.clave === clave ? { ...l, ...cambio } : l)));

  const generar = async () => {
    if (enviando || lineas.length === 0) return;
    setError(null);
    setSkuConError(null);
    const datos = DatosPreventa.safeParse({
      clienteId: cliente?.id ?? null,
      sucursalId,
      observaciones,
      lineas: lineas.map((l) => ({
        productoUnidadId: l.productoUnidadId,
        cantidad: normalizarNumero(l.cantidad),
        descuentoManualPct: l.descuento.replace(',', '.') || '0',
        bodegaId: l.bodegaId || null,
      })),
    });
    if (!datos.success) {
      const i = datos.error.issues[0];
      const linea = i?.path[0] === 'lineas' && typeof i.path[1] === 'number' ? lineas[i.path[1]] : undefined;
      setSkuConError(linea?.sku ?? null);
      setError(linea ? `${linea.sku}: ${i?.message}` : (i?.message ?? 'Revise los datos'));
      return;
    }
    if (resultado?.bloqueada) {
      setError('Hay líneas que no se pueden vender así: revise el precio o el descuento.');
      return;
    }
    setEnviando(true);
    let aprobacionId: string | null = null;
    if (resultado?.requiereAutorizacion) {
      const a = await solicitarAutorizacion({
        accion: 'venta:descuento_extra',
        contexto: contextoDescuentosVenta(datos.data.clienteId, datos.data.lineas),
        motivo: 'Descuento especial en venta de mostrador',
        resumen: `${cliente?.razonSocial ?? 'Consumidor final'} · ${formatoPesos(resultado.total)}`,
      });
      if (!a) {
        setEnviando(false);
        return;
      }
      aprobacionId = a.id;
    }
    try {
      const r = await api('/ventas/preventas', { metodo: 'POST', cuerpo: { ...datos.data, aprobacionId }, esquema: PreventaCreada });
      router.push(`/ventas/preventas/${r.id}?nueva=1`);
    } catch (e) {
      if (e instanceof ErrorApi && typeof e.detalle?.sku === 'string') setSkuConError(e.detalle.sku);
      setError(erroresDeApi(e).general ?? 'No fue posible generar el ticket');
      setEnviando(false);
    }
  };
  useAtajos({ [GENERAR]: () => void generar(), 'ctrl+enter': () => void generar() });

  return (
    <div className="space-y-5">
      {error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{error}</Alerta>}

      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          <SelectorProducto etiqueta="Producto" placeholder="Escanee el código o busque por SKU o nombre…" onElegir={(p) => void agregar(p.id)} />

          {resultado && !resultado.bloqueada && resultado.requiereAutorizacion && (
            <Alerta tono="alerta" icono={<KeyRound size={15} />}>
              Un descuento supera el {formatoPorcentaje(resultado.descuentoLibrePct)} libre: al generar el ticket, un supervisor deberá autorizarlo.
            </Alerta>
          )}

          <Card icono={<ShoppingCart size={20} strokeWidth={1.75} />} titulo="Pedido" descripcion={resultado ? `Lista ${resultado.lista.nombre}` : 'Escanee o busque los productos.'}>
            {lineas.length === 0 && <p className="py-10 text-center text-[13px] text-nh-muted">Aún no hay productos. Escanear dos veces el mismo suma una unidad.</p>}
            {lineas.length > 0 && (
              <div className="-mx-4 overflow-x-auto">
                <table className="w-full min-w-760px text-[12px] tabular-nums">
                  <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                    <tr>
                      <th scope="col" className={th}>Producto</th>
                      <th scope="col" className={cn(th, 'w-28')}>Presentación</th>
                      {variasBodegas && <th scope="col" className={cn(th, 'w-36')}>Bodega</th>}
                      <th scope="col" className={cn(th, 'w-24 text-right')}>Cantidad</th>
                      <th scope="col" className={cn(th, 'w-20 text-right')}>Desc. %</th>
                      <th scope="col" className={cn(th, 'text-right')}>Precio con IVA</th>
                      <th scope="col" className={cn(th, 'text-right')}>Total</th>
                      <th scope="col" className={cn(th, 'w-10')}>
                        <span className="sr-only">Quitar</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-nh-border">
                    {lineas.map((l, i) => {
                      const r = resultado?.lineas[i]?.productoUnidadId === l.productoUnidadId ? resultado.lineas[i] : undefined;
                      return (
                        <tr key={l.clave} className={cn('text-nh-text', skuConError === l.sku && 'bg-nh-danger/10')}>
                          <td className={cn(td, 'max-w-240px')}>
                            <span className="font-mono font-semibold text-nh-strong">{l.sku}</span>
                            <p className="truncate text-[11px] text-nh-muted">{l.nombre}</p>
                            {r?.error && <p className="text-[11px] text-nh-danger">{r.error.mensaje}</p>}
                            {r?.estadoMargen === 'LIMITADO' && (
                              <p className="flex items-center gap-1 text-[10px] text-nh-warning">
                                <Scissors size={11} aria-hidden /> Descuento por volumen recortado por el margen mínimo
                              </p>
                            )}
                            {r && Number(r.descuentoVolumenPct) > 0 && <p className="text-[10px] text-nh-success">Volumen −{formatoPorcentaje(r.descuentoVolumenPct)}</p>}
                          </td>
                          <td className={td}>
                            <label htmlFor={`pres-${l.clave}`} className="sr-only">
                              Presentación de {l.sku}
                            </label>
                            <select id={`pres-${l.clave}`} value={l.productoUnidadId} onChange={(e) => cambiar(l.clave, { productoUnidadId: e.target.value })} className={selector}>
                              {l.presentaciones.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.unidad}
                                  {Number(p.factor) !== 1 ? ` × ${formatoCantidad(p.factor)}` : ''}
                                </option>
                              ))}
                            </select>
                          </td>
                          {variasBodegas && (
                            <td className={td}>
                              <label htmlFor={`bod-${l.clave}`} className="sr-only">
                                Bodega de {l.sku}
                              </label>
                              <select id={`bod-${l.clave}`} value={l.bodegaId} onChange={(e) => cambiar(l.clave, { bodegaId: e.target.value })} className={selector}>
                                <option value="">Predeterminada</option>
                                {sede?.bodegas.map((b) => (
                                  <option key={b.id} value={b.id}>
                                    {b.nombre}
                                  </option>
                                ))}
                              </select>
                            </td>
                          )}
                          <td className={td}>
                            <label htmlFor={`cant-${l.clave}`} className="sr-only">
                              Cantidad de {l.sku}
                            </label>
                            <input
                              id={`cant-${l.clave}`}
                              ref={(el) => {
                                if (el) cantidades.current.set(l.clave, el);
                                else cantidades.current.delete(l.clave);
                              }}
                              inputMode="decimal"
                              value={l.cantidad}
                              onFocus={(e) => e.target.select()}
                              onChange={(e) => cambiar(l.clave, { cantidad: e.target.value })}
                              className={entrada}
                            />
                          </td>
                          <td className={td}>
                            <label htmlFor={`desc-${l.clave}`} className="sr-only">
                              Descuento manual de {l.sku}
                            </label>
                            <input
                              id={`desc-${l.clave}`}
                              inputMode="decimal"
                              value={l.descuento}
                              onFocus={(e) => e.target.select()}
                              onChange={(e) => cambiar(l.clave, { descuento: e.target.value })}
                              aria-invalid={r?.error?.codigo === 'MARGEN_MINIMO'}
                              className={cn(entrada, r?.error?.codigo === 'MARGEN_MINIMO' && 'border-nh-danger')}
                            />
                            {r?.requiereAutorizacion && (
                              <p className="mt-0.5 flex items-center justify-end gap-1 text-[10px] text-nh-warning">
                                <KeyRound size={10} aria-hidden /> supervisor
                              </p>
                            )}
                          </td>
                          <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>{r && !r.error ? formatoPesos(r.precioUnitarioConIva) : '—'}</td>
                          <td className={cn(td, 'whitespace-nowrap text-right font-mono font-semibold text-nh-strong')}>{r && !r.error ? formatoPesos(r.total) : '—'}</td>
                          <td className={cn(td, 'text-right')}>
                            <IconButton etiqueta={`Quitar ${l.sku}`} onClick={() => setLineas((ls) => ls.filter((x) => x.clave !== l.clave))} className="size-7 text-nh-muted hover:bg-white/5 hover:text-nh-danger">
                              <Trash2 size={14} />
                            </IconButton>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>

        <aside className="space-y-4">
          <Card icono={<UserRound size={20} strokeWidth={1.75} />} titulo="Cliente" descripcion="Opcional: sin cliente, la caja factura a consumidor final.">
            <div className="space-y-3">
              <SelectorCliente etiqueta="Cliente" valor={cliente} onCambio={setCliente} />
              {(opciones.datos?.sucursales.length ?? 0) > 1 && (
                <Selector
                  etiqueta="Sede donde se cobra"
                  vacia="Elija la sede"
                  opciones={(opciones.datos?.sucursales ?? []).map((x) => ({ valor: x.id, etiqueta: x.nombre }))}
                  value={sucursalId}
                  onChange={(e) => {
                    setSucursalId(e.target.value);
                    setLineas((ls) => ls.map((l) => ({ ...l, bodegaId: '' })));
                  }}
                />
              )}
              <AreaTexto etiqueta="Nota para la caja" rows={2} value={observaciones} placeholder="Ej.: corte el cable en dos tramos de 25 m" onChange={(e) => setObservaciones(e.target.value)} />
            </div>
          </Card>

          {resultado && lineas.length > 0 && (
            <KpiRow
              items={[
                { etiqueta: 'Subtotal', valor: formatoPesos(resultado.subtotal) },
                { etiqueta: 'IVA', valor: formatoPesos(resultado.iva) },
              ]}
            />
          )}
          <div className="rounded-md border border-nh-border bg-nh-surface p-4">
            <p className="text-[11px] uppercase tracking-wider text-nh-muted">Total a pagar</p>
            <p className="font-mono text-3xl font-bold text-nh-strong tabular-nums">{formatoPesos(resultado && lineas.length ? resultado.total : 0)}</p>
            <p className="mt-1 text-[11px] text-nh-muted">
              El ticket vale {opciones.datos?.vigenciaHoras ?? 12} horas. El inventario se descuenta al cobrar en caja.
            </p>
            <Boton className="mt-3 w-full" icono={<ReceiptText size={15} />} cargando={enviando} disabled={lineas.length === 0 || !sucursalId} onClick={() => void generar()}>
              Generar ticket
              <Kbd className="ml-1 border-white/30 bg-white/10 text-white">{etiquetaCombo(GENERAR)}</Kbd>
            </Boton>
          </div>
        </aside>
      </div>
    </div>
  );
}