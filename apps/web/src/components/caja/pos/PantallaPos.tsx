'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AlertTriangle, CheckCircle2, PackageCheck, Printer, ReceiptText, Scale, ScanBarcode, ShoppingCart, Trash2, Truck, X } from 'lucide-react';
import {
  type ClienteResumen, EstadoCaja, type FacturaEmitida, type ModalidadEntrega, PreventaDetalle, Previsualizacion, ProductoDetalle, SolicitudPrevisualizacion,
  type TipoDocumentoVenta, VentasTurno,
} from '@nohemi/contracts';
import { Alerta, Badge, Boton, Card, Dialogo, IconButton, Kbd, cn } from '@nohemi/ui';
import { SelectorProducto } from '@/components/catalogo/SelectorProducto';
import { Cargando } from '@/components/comun/Cargando';
import { SelectorCliente } from '@/components/ventas/clientes/SelectorCliente';
import { useAtajos } from '@/hooks/UseAtajos';
import { useDiferido } from '@/hooks/useDiferido';
import { useRecurso } from '@/hooks/useRecurso';
import { api } from '@/lib/api';
import { etiquetaCombo } from '@/lib/atajos';
import { formatoCantidad, formatoPorcentaje } from '@/lib/catalogo';
import { normalizarNumero } from '@/lib/compras';
import { formatoPesos } from '@/lib/formato';
import { erroresDeApi } from '@/lib/formularios';
import { ETIQUETA_MEDIO, basculaDisponible, leerBascula, nuevoCarrito, pesoEnUnidad } from '@/lib/pos';
import { pareceTicket } from '@/lib/preventas';
import { DialogoPago, type VentaParaCobrar } from './DialogoPago';

const th = 'px-2 py-2 text-left font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-top first:pl-4 last:pr-4';
const entrada = 'h-8 w-full rounded border border-nh-border bg-nh-canvas px-2 text-right font-mono text-[12px] text-nh-strong outline-none focus:border-nh-primary-bright';
// F12 abre las herramientas del navegador: el cobro usa F9, como generar el ticket de preventa
const COBRAR = 'f9';
const TICKET = 'f8';

interface Linea {
  clave: string;
  productoId: string;
  sku: string;
  productoUnidadId: string;
  cantidad: string;
  descuento: string;
}

const MODALIDADES: { valor: ModalidadEntrega; etiqueta: string; ayuda: string }[] = [
  { valor: 'INMEDIATA', etiqueta: 'Se lo lleva', ayuda: 'Bodega alista todo y sale por portería' },
  { valor: 'DOMICILIO', etiqueta: 'Domicilio', ayuda: 'Se despacha a una obra del cliente' },
  { valor: 'PARCIAL', etiqueta: 'Parcial', ayuda: 'Lleva una parte; el resto queda en custodia' },
];

/**
 * RF-14 · Punto de venta: escanee el ticket del vendedor (F8) o los productos para una venta
 * directa; identifique al cliente si pide factura a su nombre; elija la entrega y cobre (F9).
 * Lo que se retire del carrito antes de cobrar queda registrado (CB-07).
 */
export function PantallaPos() {
  const params = useSearchParams();
  const caja = useRecurso('/caja/turno', EstadoCaja);
  const turno = useRecurso('/caja/facturas', VentasTurno);
  const [carrito, setCarrito] = useState(nuevoCarrito);
  const [ticket, setTicket] = useState('');
  const [preventa, setPreventa] = useState<{ id: string; codigoTicket: string; cliente: ClienteResumen | null } | null>(null);
  const [lineas, setLineas] = useState<Linea[]>([]);
  const [cliente, setCliente] = useState<ClienteResumen | null>(null);
  const [tipo, setTipo] = useState<TipoDocumentoVenta | null>(null);
  const [modalidad, setModalidad] = useState<ModalidadEntrega>('INMEDIATA');
  const [direccionId, setDireccionId] = useState('');
  const [entregas, setEntregas] = useState<Record<string, string>>({});
  const [previa, setPrevia] = useState<Previsualizacion | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cobrando, setCobrando] = useState(false);
  const [emitida, setEmitida] = useState<FacturaEmitida | null>(null);
  const [pesando, setPesando] = useState<string | null>(null);
  const campoTicket = useRef<HTMLInputElement>(null);

  const reiniciar = useCallback(() => {
    setCarrito(nuevoCarrito());
    setPreventa(null);
    setLineas([]);
    setCliente(null);
    setTipo(null);
    setModalidad('INMEDIATA');
    setDireccionId('');
    setEntregas({});
    setPrevia(null);
    setError(null);
    setTicket('');
  }, []);

  const cargarTicket = useCallback(async (codigo: string) => {
    if (!pareceTicket(codigo)) {
      setError('El ticket tiene la forma PV00000123');
      return;
    }
    try {
      const p = await api(`/ventas/preventas/ticket/${codigo.trim().toUpperCase()}`, { esquema: PreventaDetalle });
      if (!p.permisos.cobrar) {
        setError(`El ticket ${p.codigoTicket} está ${p.estado === 'ABIERTA' ? 'abierto, pero su rol no cobra' : p.estado.toLowerCase()}`);
        return;
      }
      reiniciar();
      setPreventa({ id: p.id, codigoTicket: p.codigoTicket, cliente: p.cliente ? { id: p.cliente.id, razonSocial: p.cliente.razonSocial, identificacion: p.cliente.identificacion } as ClienteResumen : null });
    } catch (e) {
      setError(erroresDeApi(e).general ?? 'No fue posible abrir el ticket');
    }
  }, [reiniciar]);

  // «Cobrar en caja» desde el detalle de la preventa llega con ?ticket=PV…
  const inicial = params.get('ticket');
  useEffect(() => {
    if (inicial) void cargarTicket(inicial);
  }, [inicial, cargarTicket]);

  const solicitud = useMemo(
    () =>
      SolicitudPrevisualizacion.safeParse({
        preventaId: preventa?.id ?? null,
        clienteId: preventa?.cliente?.id ?? cliente?.id ?? null,
        lineas: preventa ? [] : lineas.map((l) => ({ productoUnidadId: l.productoUnidadId, cantidad: normalizarNumero(l.cantidad), descuentoManualPct: l.descuento.replace(',', '.') || '0' })),
      }),
    [preventa, cliente, lineas],
  );
  const diferida = useDiferido(solicitud.success ? JSON.stringify(solicitud.data) : '', 250);
  useEffect(() => {
    if (!diferida) {
      setPrevia(null);
      return;
    }
    let vigente = true;
    api('/caja/cobros/previsualizacion', { metodo: 'POST', cuerpo: JSON.parse(diferida), esquema: Previsualizacion })
      .then((r) => vigente && (setPrevia(r), setError(null)))
      .catch((e) => vigente && (setPrevia(null), setError(erroresDeApi(e).general ?? 'No fue posible calcular la venta')));
    return () => {
      vigente = false;
    };
  }, [diferida]);

  const documento: TipoDocumentoVenta = tipo ?? previa?.documentoSugerido ?? 'POS';

  const agregar = async (productoId: string) => {
    if (preventa) {
      setError('Está cobrando un ticket: quítelo para hacer una venta directa');
      return;
    }
    try {
      const p = await api(`/catalogo/productos/${productoId}`, { esquema: ProductoDetalle });
      const venta = p.presentaciones.filter((x) => x.esVenta && x.estado === 'ACTIVO');
      const predet = venta.find((x) => x.predeterminadaVenta) ?? venta[0];
      if (!predet) {
        setError(`${p.sku} no tiene presentaciones de venta`);
        return;
      }
      const existente = lineas.find((l) => l.productoUnidadId === predet.id);
      if (existente) {
        cambiar(existente.clave, { cantidad: String((Number(normalizarNumero(existente.cantidad)) || 0) + 1) });
        return;
      }
      setLineas((ls) => [...ls, { clave: `${p.id}-${Date.now()}`, productoId: p.id, sku: p.sku, productoUnidadId: predet.id, cantidad: '1', descuento: '0' }]);
    } catch (e) {
      setError(erroresDeApi(e).general ?? 'No fue posible cargar el producto');
    }
  };
  const cambiar = (clave: string, c: Partial<Linea>) => setLineas((ls) => ls.map((l) => (l.clave === clave ? { ...l, ...c } : l)));

  /** CB-07: quitar un producto ya escaneado deja rastro con su valor. */
  const quitar = (l: Linea) => {
    const v = previa?.lineas.find((x) => x.productoUnidadId === l.productoUnidadId);
    setLineas((ls) => ls.filter((x) => x.clave !== l.clave));
    void api('/caja/carrito/eventos', {
      metodo: 'POST',
      cuerpo: { carritoRef: carrito, productoId: l.productoId, cantidad: normalizarNumero(l.cantidad) || '1', valor: v?.total ?? '0' },
    }).catch(() => undefined);
  };

  const pesar = async (l: Linea, unidad: string) => {
    setPesando(l.clave);
    try {
      cambiar(l.clave, { cantidad: pesoEnUnidad(await leerBascula(), unidad) });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setPesando(null);
    }
  };

  const venta: VentaParaCobrar | null = previa
    ? {
        preventaId: preventa?.id ?? null,
        clienteId: previa.cliente.id,
        lineas: preventa ? [] : solicitud.success ? solicitud.data.lineas : [],
        tipoDocumento: documento,
        modalidad,
        direccionId: modalidad === 'DOMICILIO' ? direccionId || null : null,
        entregasAhora:
          modalidad === 'PARCIAL'
            ? previa.lineas.filter((x) => Number(normalizarNumero(entregas[x.productoUnidadId] ?? '0')) > 0).map((x) => ({ productoUnidadId: x.productoUnidadId, cantidad: normalizarNumero(entregas[x.productoUnidadId] ?? '0') }))
            : [],
        observaciones: null,
      }
    : null;

  const abrirCobro = () => {
    if (!previa || !venta) return;
    if (previa.faltantes.length > 0) {
      setError(`No alcanza el disponible de ${previa.faltantes.map((f) => `${f.sku} (hay ${formatoCantidad(f.disponible)})`).join(', ')}: ajuste antes de cobrar`);
      return;
    }
    if (modalidad === 'DOMICILIO' && !direccionId) {
      setError('Elija la obra a la que se despacha');
      return;
    }
    setCobrando(true);
  };
  const enCaja = caja.datos?.turno?.estado === 'ABIERTO' && caja.datos.esPropio;
  useAtajos({ [COBRAR]: abrirCobro, [TICKET]: () => campoTicket.current?.focus() }, enCaja && !cobrando && !emitida);

  if (!caja.datos) return caja.error ? <Alerta tono="peligro">{caja.error}</Alerta> : <Cargando mensaje="Abriendo la caja…" />;
  if (!enCaja) {
    return (
      <div className="mx-auto max-w-xl pt-10">
        <Card icono={<ShoppingCart size={20} strokeWidth={1.75} />} titulo="Caja sin turno" descripcion="Para cobrar, abra su turno en esta terminal POS.">
          <Link href="/caja" className="inline-flex">
            <Boton tabIndex={-1}>Ir a Caja y Tesorería</Boton>
          </Link>
        </Card>
      </div>
    );
  }

  const conCliente = previa && !previa.cliente.consumidorFinal;
  return (
    <div className="mx-auto max-w-1500px space-y-4">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold text-nh-strong">Punto de venta</h1>
        <Badge tono="exito">{caja.datos.terminal?.codigo}</Badge>
        <span className="text-[12px] text-nh-muted">
          Turno de {caja.datos.turno?.cajero.nombre} · {turno.datos?.facturas.length ?? 0} ventas por {formatoPesos(turno.datos?.total ?? 0)}
        </span>
        <Link href="/caja" className="ml-auto text-[12px] text-nh-muted hover:text-nh-strong hover:underline">
          Caja y Tesorería
        </Link>
      </header>

      {error && (
        <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>
          {error}
        </Alerta>
      )}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-4">
          <div className="grid gap-3 md:grid-cols-[260px_1fr]">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void cargarTicket(ticket);
              }}
            >
              <label htmlFor="ticket-pos" className="mb-1 flex items-center justify-between text-[12px] font-medium text-nh-text">
                Ticket de preventa <Kbd>{etiquetaCombo(TICKET)}</Kbd>
              </label>
              <div className="relative">
                <ScanBarcode size={16} className="pointer-events-none absolute inset-y-0 left-3 my-auto text-nh-muted" aria-hidden />
                <input
                  id="ticket-pos"
                  ref={campoTicket}
                  autoFocus
                  value={ticket}
                  onChange={(e) => setTicket(e.target.value)}
                  placeholder="PV00000123"
                  autoComplete="off"
                  className="h-10 w-full rounded-md border border-nh-border bg-nh-canvas pl-9 pr-3 font-mono text-sm uppercase text-nh-strong outline-none focus:border-nh-primary-bright"
                />
              </div>
            </form>
            <SelectorProducto etiqueta="Producto (venta directa)" placeholder="Escanee el código o busque por SKU o nombre…" onElegir={(p) => void agregar(p.id)} />
          </div>

          {preventa && (
            <Alerta tono="info" icono={<ReceiptText size={15} />}>
              <span className="flex flex-wrap items-center gap-2">
                Cobrando el ticket <b className="font-mono">{preventa.codigoTicket}</b>
                {previa?.preventa && <span>de {previa.preventa.vendedor}</span>}
                {previa?.preventa?.observaciones && <span className="text-nh-warning">· {previa.preventa.observaciones}</span>}
                <button type="button" onClick={reiniciar} className="ml-auto inline-flex items-center gap-1 text-[12px] hover:underline">
                  <X size={13} /> Quitar ticket
                </button>
              </span>
            </Alerta>
          )}

          <Card icono={<ShoppingCart size={20} strokeWidth={1.75} />} titulo="Venta" descripcion={previa ? `Lista: ${previa.lista}` : 'Escanee un ticket o los productos.'}>
            {!previa && lineas.length === 0 && <p className="py-12 text-center text-[13px] text-nh-muted">Sin productos. Escanear dos veces el mismo suma una unidad.</p>}
            {!previa && lineas.length > 0 && (
              // Mientras la venta no se puede liquidar (p. ej. un producto sin precio), se puede corregir o quitar
              <ul className="divide-y divide-nh-border text-[12px]">
                {lineas.map((l) => (
                  <li key={l.clave} className="flex items-center gap-2 py-2">
                    <span className="min-w-0 flex-1 truncate font-mono text-nh-strong">{l.sku}</span>
                    <label htmlFor={`cant-${l.clave}`} className="sr-only">
                      Cantidad de {l.sku}
                    </label>
                    <input id={`cant-${l.clave}`} inputMode="decimal" value={l.cantidad} onChange={(e) => cambiar(l.clave, { cantidad: e.target.value })} className={cn(entrada, 'w-24')} />
                    <IconButton etiqueta={`Quitar ${l.sku}`} onClick={() => quitar(l)} className="size-7 text-nh-muted hover:bg-white/5 hover:text-nh-danger">
                      <Trash2 size={14} />
                    </IconButton>
                  </li>
                ))}
              </ul>
            )}
            {previa && (
              <div className="-mx-4 overflow-x-auto">
                <table className="w-full min-w-640px text-[12px] tabular-nums">
                  <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                    <tr>
                      <th scope="col" className={th}>Producto</th>
                      <th scope="col" className={cn(th, 'w-36 text-right')}>Cantidad</th>
                      <th scope="col" className={cn(th, 'w-20 text-right')}>Desc. %</th>
                      {modalidad === 'PARCIAL' && <th scope="col" className={cn(th, 'w-24 text-right')}>Lleva ahora</th>}
                      <th scope="col" className={cn(th, 'text-right')}>Precio</th>
                      <th scope="col" className={cn(th, 'text-right')}>Total</th>
                      <th scope="col" className={cn(th, 'w-10')}>
                        <span className="sr-only">Quitar</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-nh-border">
                    {previa.lineas.map((v) => {
                      const l = lineas.find((x) => x.productoUnidadId === v.productoUnidadId);
                      const falta = previa.faltantes.some((f) => f.sku === v.sku);
                      return (
                        <tr key={v.productoUnidadId} className={cn('text-nh-text', falta && 'bg-nh-danger/10')}>
                          <td className={cn(td, 'max-w-300px')}>
                            <span className="font-mono font-semibold text-nh-strong">{v.sku}</span>
                            {v.esKit && <Badge tono="neutro" className="ml-1.5">Kit</Badge>}
                            <p className="truncate text-[11px] text-nh-muted">{v.nombre}</p>
                            <p className={cn('text-[10px]', falta ? 'text-nh-danger' : 'text-nh-muted')}>
                              {v.bodega.nombre} · disp. {formatoCantidad(v.disponibleBase)}
                            </p>
                          </td>
                          <td className={cn(td, 'text-right')}>
                            {l ? (
                              <div className="flex items-center gap-1">
                                {v.pesable && (
                                  <IconButton etiqueta={`Pesar ${v.sku} en la báscula`} disabled={!basculaDisponible() || pesando === l.clave} onClick={() => void pesar(l, v.unidad)} className="size-8 shrink-0 text-nh-muted hover:bg-white/5 hover:text-nh-strong">
                                    <Scale size={15} />
                                  </IconButton>
                                )}
                                <label htmlFor={`cant-${l.clave}`} className="sr-only">
                                  Cantidad de {v.sku}
                                </label>
                                <input id={`cant-${l.clave}`} inputMode="decimal" value={l.cantidad} onFocus={(e) => e.target.select()} onChange={(e) => cambiar(l.clave, { cantidad: e.target.value })} className={entrada} />
                                <span className="w-9 shrink-0 text-left text-[11px] text-nh-muted">{v.unidad}</span>
                              </div>
                            ) : (
                              <span className="font-mono">
                                {formatoCantidad(v.cantidad)} {v.unidad}
                              </span>
                            )}
                          </td>
                          <td className={cn(td, 'text-right')}>
                            {l ? (
                              <>
                                <label htmlFor={`desc-${l.clave}`} className="sr-only">
                                  Descuento de {v.sku}
                                </label>
                                <input id={`desc-${l.clave}`} inputMode="decimal" value={l.descuento} onFocus={(e) => e.target.select()} onChange={(e) => cambiar(l.clave, { descuento: e.target.value })} className={entrada} />
                              </>
                            ) : (
                              <span className="font-mono text-[11px]">{Number(v.descuentoManualPct) + Number(v.descuentoVolumenPct) > 0 ? formatoPorcentaje(String(Number(v.descuentoManualPct) + Number(v.descuentoVolumenPct))) : '—'}</span>
                            )}
                          </td>
                          {modalidad === 'PARCIAL' && (
                            <td className={td}>
                              <label htmlFor={`ahora-${v.productoUnidadId}`} className="sr-only">
                                Cuánto de {v.sku} se lleva ahora
                              </label>
                              <input
                                id={`ahora-${v.productoUnidadId}`}
                                inputMode="decimal"
                                value={entregas[v.productoUnidadId] ?? '0'}
                                onFocus={(e) => e.target.select()}
                                onChange={(e) => setEntregas((x) => ({ ...x, [v.productoUnidadId]: e.target.value }))}
                                className={entrada}
                              />
                            </td>
                          )}
                          <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>{formatoPesos(v.precioUnitarioConIva)}</td>
                          <td className={cn(td, 'whitespace-nowrap text-right font-mono font-semibold text-nh-strong')}>{formatoPesos(v.total)}</td>
                          <td className={cn(td, 'text-right')}>
                            {l && (
                              <IconButton etiqueta={`Quitar ${v.sku}`} onClick={() => quitar(l)} className="size-7 text-nh-muted hover:bg-white/5 hover:text-nh-danger">
                                <Trash2 size={14} />
                              </IconButton>
                            )}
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
          <Card titulo="Cliente">
            {preventa?.cliente ? (
              <p className="text-[13px] text-nh-strong">
                {preventa.cliente.razonSocial}
                <span className="block font-mono text-[11px] text-nh-muted">{preventa.cliente.identificacion}</span>
              </p>
            ) : (
              <SelectorCliente etiqueta="Factura a nombre de" placeholder="Consumidor final · busque por nombre o NIT" valor={cliente} onCambio={(c) => (setCliente(c), setTipo(null), setDireccionId(''))} />
            )}
            {previa?.credito && (
              <p className="mt-2 text-[11px] text-nh-muted">
                Crédito: {previa.credito.estado === 'DISPONIBLE' ? `disponible ${formatoPesos(previa.credito.disponible)} a ${previa.credito.plazoDias} días` : (previa.credito.motivo ?? previa.credito.estado)}
              </p>
            )}
          </Card>

          <Card titulo="Documento y entrega">
            <fieldset className="mb-3">
              <legend className="mb-1 text-[11px] uppercase tracking-wider text-nh-muted">Documento</legend>
              <div className="grid grid-cols-2 gap-2">
                {(['POS', 'ELECTRONICA'] as const).map((t) => (
                  <label key={t} className={cn('flex cursor-pointer items-center gap-2 rounded border px-2 py-1.5 text-[12px]', documento === t ? 'border-nh-primary-bright bg-nh-active text-nh-strong' : 'border-nh-border text-nh-text')}>
                    <input type="radio" name="documento" className="accent-nh-primary" checked={documento === t} onChange={() => setTipo(t)} />
                    {t === 'POS' ? 'POS electrónico' : 'Factura electrónica'}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="mb-1 text-[11px] uppercase tracking-wider text-nh-muted">Entrega</legend>
              <div className="space-y-1.5">
                {MODALIDADES.map((m) => (
                  <label key={m.valor} className={cn('flex cursor-pointer items-start gap-2 rounded border px-2 py-1.5 text-[12px]', modalidad === m.valor ? 'border-nh-primary-bright bg-nh-active' : 'border-nh-border')}>
                    <input type="radio" name="modalidad" className="mt-0.5 accent-nh-primary" checked={modalidad === m.valor} disabled={m.valor === 'DOMICILIO' && !conCliente} onChange={() => setModalidad(m.valor)} />
                    <span>
                      <span className="font-medium text-nh-strong">{m.etiqueta}</span>
                      <span className="block text-[11px] text-nh-muted">{m.valor === 'DOMICILIO' && !conCliente ? 'Identifique al cliente para despachar' : m.ayuda}</span>
                    </span>
                  </label>
                ))}
              </div>
              {modalidad === 'DOMICILIO' && previa && (
                <div className="mt-2">
                  <label htmlFor="obra-pos" className="mb-1 block text-[11px] uppercase tracking-wider text-nh-muted">
                    Obra
                  </label>
                  <select id="obra-pos" value={direccionId} onChange={(e) => setDireccionId(e.target.value)} className="h-9 w-full rounded border border-nh-border bg-nh-canvas px-2 text-[12px] text-nh-strong">
                    <option value="">Elija la obra…</option>
                    {previa.cliente.direcciones.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.nombre} · {d.direccion}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </fieldset>
          </Card>

          <div className="rounded-md border border-nh-border bg-nh-surface p-4">
            <dl className="space-y-1 text-[12px] text-nh-text">
              <div className="flex justify-between">
                <dt>Subtotal</dt>
                <dd className="font-mono tabular-nums">{formatoPesos(previa?.subtotal ?? 0)}</dd>
              </div>
              <div className="flex justify-between">
                <dt>IVA</dt>
                <dd className="font-mono tabular-nums">{formatoPesos(previa?.impuestos ?? 0)}</dd>
              </div>
            </dl>
            <p className="mt-2 text-[11px] uppercase tracking-wider text-nh-muted">Total</p>
            <p className="font-mono text-4xl font-bold text-nh-strong tabular-nums">{formatoPesos(previa?.total ?? 0)}</p>
            <Boton className="mt-3 h-11 w-full text-base" icono={<CheckCircle2 size={17} />} disabled={!previa} onClick={abrirCobro}>
              Cobrar
              <Kbd className="ml-1 border-white/30 bg-white/10 text-white">{etiquetaCombo(COBRAR)}</Kbd>
            </Boton>
          </div>

          {(turno.datos?.facturas.length ?? 0) > 0 && (
            <Card titulo="Últimas ventas del turno">
              <ul className="divide-y divide-nh-border text-[12px]">
                {turno.datos?.facturas.slice(0, 5).map((f) => (
                  <li key={f.id} className="flex items-center gap-2 py-1.5">
                    <a href={`/imprimir/factura/${f.id}`} target="_blank" rel="noreferrer" className="font-mono text-nh-strong hover:underline">
                      {f.documento}
                    </a>
                    <span className="min-w-0 flex-1 truncate text-nh-muted">{f.medios.map((m) => ETIQUETA_MEDIO[m]).join(' + ')}</span>
                    <span className="font-mono tabular-nums">{formatoPesos(f.total)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </aside>
      </div>

      {cobrando && previa && venta && (
        <DialogoPago
          previa={previa}
          venta={venta}
          onCerrar={() => setCobrando(false)}
          onCobrado={(f) => {
            setCobrando(false);
            setEmitida(f);
            void turno.recargar();
          }}
        />
      )}
      {emitida && (
        <Dialogo
          icono={<CheckCircle2 size={18} />}
          titulo={`Venta registrada · ${emitida.documento}`}
          descripcion={emitida.repetida ? 'Esta venta ya se había registrado: no se facturó dos veces.' : 'Factura en cola para transmitirse al ente tributario.'}
          onCerrar={() => (setEmitida(null), reiniciar())}
          pie={
            <>
              <Boton variante="secundario" icono={<Printer size={15} />} onClick={() => window.open(`/imprimir/factura/${emitida.id}`, '_blank')}>
                Imprimir tirilla
              </Boton>
              <Boton data-autofocus onClick={() => (setEmitida(null), reiniciar())}>
                Nueva venta
              </Boton>
            </>
          }
        >
          <div className="space-y-3">
            <div className="rounded-md border border-nh-success/50 bg-nh-success/10 p-4 text-center">
              <p className="text-[12px] uppercase tracking-wider text-nh-muted">Vueltos</p>
              <p className="font-mono text-4xl font-bold text-nh-success tabular-nums">{formatoPesos(emitida.cambio)}</p>
            </div>
            {Number(emitida.credito) > 0 && <p className="text-[13px] text-nh-text">A crédito: {formatoPesos(emitida.credito)} (cuenta por cobrar del cliente).</p>}
            {emitida.pendientesConfirmacion > 0 && <Alerta tono="alerta">Tesorería debe confirmar {emitida.pendientesConfirmacion === 1 ? 'la transferencia o el cheque' : `${emitida.pendientesConfirmacion} transferencias o cheques`} en el banco.</Alerta>}
            {emitida.alistamientos.length > 0 ? (
              <ul className="space-y-1 text-[13px]">
                {emitida.alistamientos.map((a) => (
                  <li key={a.numero} className="flex items-center gap-2 text-nh-text">
                    <PackageCheck size={15} className="text-nh-primary-bright" aria-hidden />
                    Orden <span className="font-mono">{a.numero}</span> enviada a {a.bodega}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="flex items-center gap-2 text-[13px] text-nh-text">
                <Truck size={15} aria-hidden /> Todo queda en custodia para retirarlo después.
              </p>
            )}
          </div>
        </Dialogo>
      )}
    </div>
  );
}