'use client';

import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Calculator, CheckCircle2, Info, KeyRound, Scissors, Trash2 } from 'lucide-react';
import { ClienteDetalle, type ClienteResumen, Liquidacion, OpcionesListas, ProductoDetalle, SolicitudLiquidacion, ValidacionCredito } from '@nohemi/contracts';
import { Alerta, Badge, Card, IconButton, KpiRow, Selector, cn } from '@nohemi/ui';
import { SelectorProducto } from '@/components/catalogo/SelectorProducto';
import { Migas } from '@/components/comun/Migas';
import { SelectorCliente } from '@/components/ventas/clientes/SelectorCliente';
import { useDiferido } from '@/hooks/useDiferido';
import { useRecurso } from '@/hooks/useRecurso';
import { api } from '@/lib/api';
import { formatoCantidad, formatoPorcentaje } from '@/lib/catalogo';
import { normalizarNumero } from '@/lib/compras';
import { formatoPesos } from '@/lib/formato';
import { erroresDeApi } from '@/lib/formularios';

const th = 'px-2 py-2 text-left font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-top first:pl-4 last:pr-4';
const entrada = 'h-8 w-full rounded border border-nh-border bg-nh-canvas px-2 text-right font-mono text-[12px] text-nh-strong outline-none focus:border-nh-primary-bright';

interface Linea {
  clave: string;
  sku: string;
  nombre: string;
  presentaciones: { id: string; unidad: string; factor: string }[];
  productoUnidadId: string;
  cantidad: string;
  descuento: string;
}

/**
 * RF-12 · Consulta de precios para quien vende: precio con IVA según la lista, descuento por
 * volumen, descuento manual con su tope por margen y cuándo se necesita PIN de supervisor.
 * No muestra costos ni márgenes.
 */
export function ConsultaPrecios({ clienteInicial }: { clienteInicial?: string }) {
  const opciones = useRecurso('/ventas/listas/opciones', OpcionesListas);
  const [listaId, setListaId] = useState('');
  const [cliente, setCliente] = useState<ClienteResumen | null>(null);
  const [credito, setCredito] = useState<ValidacionCredito | null>(null);
  const [lineas, setLineas] = useState<Linea[]>([]);
  const [resultado, setResultado] = useState<Liquidacion | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!listaId && opciones.datos?.length) setListaId(opciones.datos.find((o) => o.predeterminada)?.id ?? opciones.datos[0]?.id ?? '');
  }, [listaId, opciones.datos]);

 // Desde la ficha del cliente (?cliente=): se identifica al abrir
  useEffect(() => {
    if (!clienteInicial) return;
    api(`/ventas/clientes/${clienteInicial}`, { esquema: ClienteDetalle })
      .then((c) => setCliente(c))
      .catch((e) => setError(erroresDeApi(e).general ?? 'No fue posible cargar el cliente'));
  }, [clienteInicial]);

  const solicitud = useMemo(
    () =>
      SolicitudLiquidacion.safeParse({
        // Con cliente identificado se aplica su lista automáticamente
        listaPrecioId: cliente ? null : listaId || null,
        clienteId: cliente?.id ?? null,
        lineas: lineas.map((l) => ({ productoUnidadId: l.productoUnidadId, cantidad: normalizarNumero(l.cantidad), descuentoManualPct: l.descuento.replace(',', '.') || '0' })),
      }),
    [listaId, lineas, cliente],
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

    // RF-12: el pedido a crédito no puede superar el cupo disponible ni salir con cartera morosa
  const totalCredito = cliente && resultado && !resultado.bloqueada && resultado.cliente?.id === cliente.id ? resultado.total : null;
  useEffect(() => {
    if (!cliente) {
      setCredito(null);
      return;
    }
    let vigente = true;
    const monto = totalCredito && Number(totalCredito) > 0 ? `?monto=${totalCredito}` : '';
    api(`/ventas/clientes/${cliente.id}/credito${monto}`, { esquema: ValidacionCredito })
      .then((r) => vigente && setCredito(r))
      .catch(() => vigente && setCredito(null));
    return () => {
      vigente = false;
    };
  }, [cliente, totalCredito]);

  const agregar = async (productoId: string) => {
    try {
      const p = await api(`/catalogo/productos/${productoId}`, { esquema: ProductoDetalle });
      const venta = p.presentaciones.filter((x) => x.esVenta && x.estado === 'ACTIVO');
      const predet = venta.find((x) => x.predeterminadaVenta) ?? venta[0];
      if (!predet) {
        setError(`${p.sku} no tiene presentaciones de venta`);
        return;
      }
      setLineas((ls) => [
        ...ls,
        {
          clave: `${p.id}-${Date.now()}`,
          sku: p.sku,
          nombre: p.nombre,
          presentaciones: venta.map((x) => ({ id: x.id, unidad: x.unidad.codigo, factor: x.factor })),
          productoUnidadId: predet.id,
          cantidad: '1',
          descuento: '0',
        },
      ]);
    } catch (e) {
      setError(erroresDeApi(e).general ?? 'No fue posible cargar el producto');
    }
  };
  const cambiar = (clave: string, cambio: Partial<Linea>) => setLineas((ls) => ls.map((l) => (l.clave === clave ? { ...l, ...cambio } : l)));

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Ventas y POS', href: '/ventas' }, { titulo: 'Consulta de precios' }]} />
      <header>
        <h1 className="text-xl font-semibold text-nh-strong">Consulta de precios</h1>
        <p className="mt-0.5 text-[13px] text-nh-muted">
          Arme la compra del cliente para ver el precio final con IVA: la lista se aplica sola, el descuento por volumen según la cantidad y el manual hasta el tope que permite el margen.
        </p>
      </header>

      <div className="grid gap-3 md:grid-cols-[1fr_280px] md:items-end">
        <SelectorCliente etiqueta="Cliente (opcional)" valor={cliente} onCambio={setCliente} />
        <Selector
          etiqueta={cliente ? 'Lista del cliente' : 'Lista de precios'}
          value={cliente ? cliente.lista.id : listaId}
          disabled={cliente !== null}
          onChange={(e) => setListaId(e.target.value)}
          opciones={
            cliente && !opciones.datos?.some((o) => o.id === cliente.lista.id)
              ? [{ valor: cliente.lista.id, etiqueta: cliente.lista.nombre }]
              : (opciones.datos ?? []).map((o) => ({ valor: o.id, etiqueta: `${o.nombre}${o.predeterminada ? ' (predeterminada)' : ''}` }))
          }
        />
      </div>
      <SelectorProducto etiqueta="Agregar producto" placeholder="Escanee o busque por SKU o nombre…" onElegir={(p) => void agregar(p.id)} />

      {credito && credito.credito.estado === 'CONTADO' && (
        <Alerta tono="info" icono={<Info size={15} />}>
          {cliente?.razonSocial} es cliente de contado: no tiene cupo de crédito.
        </Alerta>
      )}
      {credito && credito.credito.estado !== 'CONTADO' && !credito.aprobado && credito.motivo && (
        <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>
          No puede llevarlo a crédito. {credito.motivo}
        </Alerta>
      )}
      {credito?.aprobado && (
        <Alerta tono="exito" icono={<CheckCircle2 size={15} />}>
          {credito.monto ? 'Puede llevarlo a crédito' : 'Puede comprar a crédito'}: disponible {formatoPesos(credito.credito.disponible)} de {formatoPesos(credito.credito.cupo)} (plazo{' '}
          {credito.credito.plazoDias} días).
        </Alerta>
      )}
      {credito?.credito.alerta && (
        <Alerta tono="alerta" icono={<Info size={15} />}>
          {credito.credito.alerta}
        </Alerta>
      )}

      {error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{error}</Alerta>}
      {resultado?.bloqueada && (
        <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>
          Hay líneas que no se pueden vender así: revise el precio o el descuento.
        </Alerta>
      )}
      {resultado && !resultado.bloqueada && resultado.requiereAutorizacion && (
        <Alerta tono="alerta" icono={<KeyRound size={15} />}>
          Un descuento manual supera el {formatoPorcentaje(resultado.descuentoLibrePct)} libre: al vender pedirá el PIN de un supervisor.
        </Alerta>
      )}

      <Card icono={<Calculator size={20} strokeWidth={1.75} />} titulo="Líneas">
        {lineas.length === 0 && <p className="py-8 text-center text-[13px] text-nh-muted">Agregue productos para ver sus precios.</p>}
        {lineas.length > 0 && (
          <div className="-mx-4 overflow-x-auto">
            <table className="w-full min-w-920px text-[12px] tabular-nums">
              <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                <tr>
                  <th scope="col" className={th}>Producto</th>
                  <th scope="col" className={cn(th, 'w-28')}>Presentación</th>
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
                            <KeyRound size={11} aria-hidden /> Requiere PIN de supervisor
                          </p>
                        )}
                      </td>
                      <td className={td}>
                        <label htmlFor={`pres-${l.clave}`} className="sr-only">
                          Presentación de {l.sku}
                        </label>
                        <select
                          id={`pres-${l.clave}`}
                          value={l.productoUnidadId}
                          onChange={(e) => cambiar(l.clave, { productoUnidadId: e.target.value })}
                          className="h-8 w-full rounded border border-nh-border bg-nh-canvas px-1 text-[12px] text-nh-strong outline-none focus:border-nh-primary-bright"
                        >
                          {l.presentaciones.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.unidad}
                              {Number(p.factor) !== 1 ? ` × ${formatoCantidad(p.factor)}` : ''}
                            </option>
                          ))}
                        </select>
                      </td>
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

      {resultado && lineas.length > 0 && (
        <KpiRow
          items={[
            { etiqueta: 'Subtotal sin IVA', valor: formatoPesos(resultado.subtotal) },
            { etiqueta: 'IVA', valor: formatoPesos(resultado.iva) },
            { etiqueta: 'Total', valor: formatoPesos(resultado.total) },
          ]}
        />
      )}
      {resultado && (
        <p className="text-[12px] text-nh-muted">
          Lista {resultado.lista.nombre}
          {resultado.cliente ? ` de ${resultado.cliente.razonSocial}` : ''} · descuento manual libre hasta {formatoPorcentaje(resultado.descuentoLibrePct)} <Badge tono="neutro">sin costos</Badge>
        </p>
      )}
    </div>
  );
}