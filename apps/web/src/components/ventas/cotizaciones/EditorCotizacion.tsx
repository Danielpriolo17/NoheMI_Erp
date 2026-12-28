'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Building2, Calculator, FileText, KeyRound, Save, Scissors, Trash2 } from 'lucide-react';
import {
  ClienteDetalle, type ClienteResumen, CotizacionCreada, type CotizacionDetalle, DatosCotizacion, Liquidacion, OpcionesCotizacion, ProductoDetalle, SolicitudLiquidacion,
} from '@nohemi/contracts';
import { Alerta, AreaTexto, Boton, Campo, Card, IconButton, Kbd, KpiRow, Selector, cn } from '@nohemi/ui';
import { SelectorProducto } from '@/components/catalogo/SelectorProducto';
import { SelectorCliente } from '@/components/ventas/clientes/SelectorCliente';
import { useAtajos } from '@/hooks/UseAtajos';
import { useDiferido } from '@/hooks/useDiferido';
import { useRecurso } from '@/hooks/useRecurso';
import { api } from '@/lib/api';
import { etiquetaCombo } from '@/lib/atajos';
import { formatoCantidad, formatoPorcentaje } from '@/lib/catalogo';
import { normalizarNumero } from '@/lib/compras';
import { formatoPesos } from '@/lib/formato';
import { erroresDeApi, erroresPorCampo } from '@/lib/formularios';

const th = 'px-2 py-2 text-left font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-top first:pl-4 last:pr-4';
const entrada = 'h-8 w-full rounded border border-nh-border bg-nh-canvas px-2 text-right font-mono text-[12px] text-nh-strong outline-none focus:border-nh-primary-bright';
const selector = 'h-8 w-full rounded border border-nh-border bg-nh-canvas px-1 text-[12px] text-nh-strong outline-none focus:border-nh-primary-bright';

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

async function presentacionesDe(productoId: string) {
  const p = await api(`/catalogo/productos/${productoId}`, { esquema: ProductoDetalle });
  const venta = p.presentaciones.filter((x) => x.esVenta && x.estado === 'ACTIVO');
  return { p, venta: venta.map((x) => ({ id: x.id, unidad: x.unidad.codigo, factor: x.factor, predeterminada: x.predeterminadaVenta })) };
}

/**
 * RF-13 · Editor de cotizaciones en borrador: cliente, obra, sede, vigencia, flete y condiciones de
 * entrega; los precios se liquidan en vivo con la lista del cliente (no se muestran costos). No
 * descuenta inventario: la reserva se decide al emitir.
 */
export function EditorCotizacion({ cotizacion, clienteInicial }: { cotizacion?: CotizacionDetalle; clienteInicial?: string }) {
  const router = useRouter();
  const opciones = useRecurso('/ventas/cotizaciones/opciones', OpcionesCotizacion);
  const [cliente, setCliente] = useState<ClienteResumen | null>(null);
  const [obras, setObras] = useState<{ id: string; nombre: string }[]>([]);
  const [direccionId, setDireccionId] = useState(cotizacion?.obra?.id ?? '');
  const [sucursalId, setSucursalId] = useState(cotizacion?.sucursal.id ?? '');
  const [vigencia, setVigencia] = useState(cotizacion ? String(cotizacion.vigenciaDias) : '');
  const [flete, setFlete] = useState(cotizacion && Number(cotizacion.valorFlete) > 0 ? cotizacion.valorFlete.replace(/\.00$/, '') : '');
  const [condiciones, setCondiciones] = useState(cotizacion?.condiciones ?? '');
  const [observaciones, setObservaciones] = useState(cotizacion?.observaciones ?? '');
  const [lineas, setLineas] = useState<Linea[]>([]);
  const [resultado, setResultado] = useState<Liquidacion | null>(null);
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  // Valores iniciales: vigencia y sede por defecto; en edición, el cliente y las líneas
  useEffect(() => {
    if (!opciones.datos) return;
    if (!vigencia) setVigencia(String(opciones.datos.vigenciaDias));
    if (!sucursalId && opciones.datos.sucursales.length === 1) setSucursalId(opciones.datos.sucursales[0]?.id ?? '');
  }, [opciones.datos, vigencia, sucursalId]);

  useEffect(() => {
    const id = cotizacion?.cliente.id ?? clienteInicial;
    if (!id) return;
    api(`/ventas/clientes/${id}`, { esquema: ClienteDetalle })
      .then(setCliente)
      .catch((e) => setError(erroresDeApi(e).general ?? 'No fue posible cargar el cliente'));
  }, [cotizacion?.cliente.id, clienteInicial]);

  useEffect(() => {
    if (!cotizacion) return;
    Promise.all(cotizacion.lineas.map((l) => presentacionesDe(l.productoId)))
      .then((ps) =>
        setLineas(
          cotizacion.lineas.map((l, i) => ({
            clave: l.id,
            sku: l.sku,
            nombre: l.nombre,
            presentaciones: ps[i]?.venta ?? [{ id: l.productoUnidadId, unidad: l.unidad, factor: l.factor }],
            productoUnidadId: l.productoUnidadId,
            cantidad: l.cantidad,
            descuento: Number(l.descuentoManualPct) > 0 ? String(Number(l.descuentoManualPct)) : '0',
            bodegaId: l.bodega?.id ?? '',
          })),
        ),
      )
      .catch((e) => setError(erroresDeApi(e).general ?? 'No fue posible cargar las líneas'));
  }, [cotizacion]);

  // Obras activas del cliente elegido
  useEffect(() => {
    if (!cliente) {
      setObras([]);
      return;
    }
    api(`/ventas/clientes/${cliente.id}`, { esquema: ClienteDetalle })
      .then((c) => setObras(c.obras.filter((o) => o.estado === 'ACTIVO').map((o) => ({ id: o.id, nombre: `${o.nombreObra} · ${o.direccion}` }))))
      .catch(() => setObras([]));
  }, [cliente]);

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
      const { p, venta } = await presentacionesDe(productoId);
      const predet = venta.find((x) => x.predeterminada) ?? venta[0];
      if (!predet) {
        setError(`${p.sku} no tiene presentaciones de venta`);
        return;
      }
      if (lineas.some((l) => l.productoUnidadId === predet.id)) {
        setError(`${p.sku} ya está en la cotización: ajuste su cantidad`);
        return;
      }
      setLineas((ls) => [...ls, { clave: `${p.id}-${Date.now()}`, sku: p.sku, nombre: p.nombre, presentaciones: venta, productoUnidadId: predet.id, cantidad: '1', descuento: '0', bodegaId: '' }]);
    } catch (e) {
      setError(erroresDeApi(e).general ?? 'No fue posible cargar el producto');
    }
  };
  const cambiar = (clave: string, cambio: Partial<Linea>) => setLineas((ls) => ls.map((l) => (l.clave === clave ? { ...l, ...cambio } : l)));

  const guardar = async () => {
    if (enviando) return;
    setError(null);
    const datos = DatosCotizacion.safeParse({
      clienteId: cliente?.id,
      direccionId: direccionId || null,
      sucursalId,
      vigenciaDias: vigencia,
      valorFlete: normalizarNumero(flete) || '0',
      condiciones,
      observaciones,
      lineas: lineas.map((l) => ({
        productoUnidadId: l.productoUnidadId,
        cantidad: normalizarNumero(l.cantidad),
        descuentoManualPct: l.descuento.replace(',', '.') || '0',
        bodegaId: l.bodegaId || null,
      })),
    });
    if (!datos.success) {
      setErrores(erroresPorCampo(datos.error.issues));
      setError(datos.error.issues[0]?.path[0] === 'lineas' ? (datos.error.issues[0]?.message ?? 'Revise las líneas') : 'Revise los campos marcados.');
      return;
    }
    setErrores({});
    setEnviando(true);
    try {
      if (cotizacion) {
        await api(`/ventas/cotizaciones/${cotizacion.id}`, { metodo: 'PUT', cuerpo: datos.data });
        router.push(`/ventas/cotizaciones/${cotizacion.id}`);
      } else {
        const r = await api('/ventas/cotizaciones', { metodo: 'POST', cuerpo: datos.data, esquema: CotizacionCreada });
        router.push(`/ventas/cotizaciones/${r.id}`);
      }
    } catch (e) {
      const r = erroresDeApi(e);
      setErrores(r.campos);
      setError(r.general ?? 'Revise los campos marcados.');
      setEnviando(false);
    }
  };
  useAtajos({ 'ctrl+s': () => void guardar() });

  const totalConFlete = resultado ? (Number(resultado.total) + Number(normalizarNumero(flete) || 0)).toFixed(2) : null;

  return (
    <div className="space-y-5">
      {error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{error}</Alerta>}

      <Card icono={<Building2 size={20} strokeWidth={1.75} />} titulo="Cliente y entrega" descripcion="La lista de precios del cliente se aplica sola.">
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <SelectorCliente
              etiqueta="Cliente"
              valor={cliente}
              onCambio={(c) => {
                setCliente(c);
                setDireccionId('');
              }}
            />
            {errores.clienteId && <p className="mt-1 text-[11px] text-nh-danger">{errores.clienteId}</p>}
          </div>
          <Selector
            etiqueta="Obra o dirección de entrega"
            vacia={cliente ? (obras.length ? 'Sin obra (dirección principal)' : 'El cliente no tiene obras activas') : 'Elija primero el cliente'}
            opciones={obras.map((o) => ({ valor: o.id, etiqueta: o.nombre }))}
            value={direccionId}
            error={errores.direccionId}
            onChange={(e) => setDireccionId(e.target.value)}
          />
          <Selector
            etiqueta="Sede"
            vacia={opciones.datos?.sucursales.length === 1 ? undefined : 'Elija la sede'}
            opciones={(opciones.datos?.sucursales ?? []).map((x) => ({ valor: x.id, etiqueta: x.nombre }))}
            value={sucursalId}
            error={errores.sucursalId}
            onChange={(e) => {
              setSucursalId(e.target.value);
              setLineas((ls) => ls.map((l) => ({ ...l, bodegaId: '' })));
            }}
          />
          <div className="grid grid-cols-2 gap-3">
            <Campo etiqueta="Vigencia (días)" inputMode="numeric" value={vigencia} error={errores.vigenciaDias} onChange={(e) => setVigencia(e.target.value.replace(/\D/g, ''))} className="[&_input]:font-mono" />
            <Campo etiqueta="Flete ($, sin IVA)" inputMode="decimal" value={flete} error={errores.valorFlete} placeholder="0" onChange={(e) => setFlete(e.target.value)} className="[&_input]:font-mono" />
          </div>
        </div>
      </Card>

      <SelectorProducto etiqueta="Agregar producto" placeholder="Escanee o busque por SKU o nombre…" onElegir={(p) => void agregar(p.id)} />

      {resultado?.bloqueada && (
        <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>
          Hay líneas que no se pueden cotizar así: revise el precio o el descuento.
        </Alerta>
      )}
      {resultado && !resultado.bloqueada && resultado.requiereAutorizacion && (
        <Alerta tono="alerta" icono={<KeyRound size={15} />}>
          Un descuento manual supera el {formatoPorcentaje(resultado.descuentoLibrePct)} libre: al emitir, un supervisor deberá autorizarlo.
        </Alerta>
      )}

      <Card icono={<Calculator size={20} strokeWidth={1.75} />} titulo="Productos" descripcion={resultado ? `Lista ${resultado.lista.nombre}` : undefined}>
        {lineas.length === 0 && <p className="py-8 text-center text-[13px] text-nh-muted">Agregue los productos de la cotización.</p>}
        {lineas.length > 0 && (
          <div className="-mx-4 overflow-x-auto">
            <table className="w-full min-w-980px text-[12px] tabular-nums">
              <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                <tr>
                  <th scope="col" className={th}>Producto</th>
                  <th scope="col" className={cn(th, 'w-28')}>Presentación</th>
                  {variasBodegas && <th scope="col" className={cn(th, 'w-36')}>Bodega</th>}
                  <th scope="col" className={cn(th, 'w-24 text-right')}>Cantidad</th>
                  <th scope="col" className={cn(th, 'w-24 text-right')}>Desc. manual %</th>
                  <th scope="col" className={cn(th, 'text-right')}>Desc. volumen</th>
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
                    <tr key={l.clave} className="text-nh-text">
                      <td className={cn(td, 'max-w-260px')}>
                        <span className="font-mono font-semibold text-nh-strong">{l.sku}</span>
                        <p className="truncate text-[11px] text-nh-muted">{l.nombre}</p>
                        {r?.listaAplicada && r.listaAplicada.id !== resultado?.lista.id && <p className="text-[10px] text-nh-warning">Precio de la lista {r.listaAplicada.nombre}</p>}
                        {r?.error && <p className="text-[11px] text-nh-danger">{r.error.mensaje}</p>}
                        {r?.estadoMargen === 'LIMITADO' && (
                          <p className="flex items-center gap-1 text-[10px] text-nh-warning">
                            <Scissors size={11} aria-hidden /> Descuento por volumen recortado por el margen mínimo
                          </p>
                        )}
                        {r?.requiereAutorizacion && (
                          <p className="flex items-center gap-1 text-[10px] text-nh-warning">
                            <KeyRound size={11} aria-hidden /> Requiere autorización de supervisor
                          </p>
                        )}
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
                        <input id={`cant-${l.clave}`} inputMode="decimal" value={l.cantidad} onChange={(e) => cambiar(l.clave, { cantidad: e.target.value })} className={entrada} />
                      </td>
                      <td className={td}>
                        <label htmlFor={`desc-${l.clave}`} className="sr-only">
                          Descuento manual de {l.sku}
                        </label>
                        <input
                          id={`desc-${l.clave}`}
                          inputMode="decimal"
                          value={l.descuento}
                          onChange={(e) => cambiar(l.clave, { descuento: e.target.value })}
                          aria-invalid={r?.error?.codigo === 'MARGEN_MINIMO'}
                          className={cn(entrada, r?.error?.codigo === 'MARGEN_MINIMO' && 'border-nh-danger')}
                        />
                        {r?.descuentoMaximoPct && <p className="mt-0.5 text-right text-[10px] text-nh-muted">máx. {formatoPorcentaje(r.descuentoMaximoPct)}</p>}
                      </td>
                      <td className={cn(td, 'text-right font-mono')}>{r && Number(r.descuentoVolumenPct) > 0 ? formatoPorcentaje(r.descuentoVolumenPct) : '—'}</td>
                      <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>
                        {r && !r.error ? formatoPesos(r.precioUnitarioConIva) : '—'}
                        {r && !r.error && <span className="block text-[10px] text-nh-muted">IVA {formatoPorcentaje(r.ivaPct)}</span>}
                      </td>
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

      {resultado && lineas.length > 0 && totalConFlete && (
        <KpiRow
          items={[
            { etiqueta: 'Subtotal sin IVA', valor: formatoPesos(resultado.subtotal) },
            { etiqueta: 'IVA', valor: formatoPesos(resultado.iva) },
            { etiqueta: 'Flete', valor: formatoPesos(normalizarNumero(flete) || '0') },
            { etiqueta: 'Total', valor: formatoPesos(totalConFlete) },
          ]}
        />
      )}

      <Card icono={<FileText size={20} strokeWidth={1.75} />} titulo="Condiciones" descripcion="Aparecen en la cotización que recibe el cliente.">
        <div className="grid gap-4 md:grid-cols-2">
          <AreaTexto
            etiqueta="Condiciones de entrega y flete"
            rows={4}
            value={condiciones}
            error={errores.condiciones}
            placeholder="Ej.: entrega en obra a las 48 horas de la orden; descargue por cuenta del cliente."
            onChange={(e) => setCondiciones(e.target.value)}
          />
          <AreaTexto etiqueta="Observaciones" rows={4} value={observaciones} error={errores.observaciones} onChange={(e) => setObservaciones(e.target.value)} />
        </div>
      </Card>

      <div className="flex justify-end">
        <Boton icono={<Save size={15} />} cargando={enviando} onClick={() => void guardar()}>
          {cotizacion ? 'Guardar borrador' : 'Crear borrador'}
          <Kbd className="ml-1 hidden border-white/30 bg-white/10 text-white sm:inline-flex">{etiquetaCombo('ctrl+s')}</Kbd>
        </Boton>
      </div>
    </div>
  );
}