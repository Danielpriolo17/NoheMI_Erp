'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Ban, CheckCircle2, Clock, KeyRound, Plus, Printer, ReceiptText, ScanBarcode, StickyNote } from 'lucide-react';
import { AnulacionPreventa, PreventaDetalle } from '@nohemi/contracts';
import { Alerta, AreaTexto, Badge, Boton, Card, Dialogo, KpiRow, cn } from '@nohemi/ui';
import { CodigoBarrasSvg } from '@/components/catalogo/CodigoBarrasSvg';
import { Cargando } from '@/components/comun/Cargando';
import { Migas } from '@/components/comun/Migas';
import { useRecurso } from '@/hooks/useRecurso';
import { api } from '@/lib/api';
import { formatoCantidad, formatoPorcentaje } from '@/lib/catalogo';
import { formatoPesos } from '@/lib/formato';
import { erroresDeApi, erroresPorCampo } from '@/lib/formularios';
import { formatoFechaHora } from '@/lib/inventario';
import { ESTADOS_PREVENTA, vencimientoTicket } from '@/lib/preventas';
import { useSesion } from '@/lib/sesion/SesionProvider';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const th = 'px-2 py-2 font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-top first:pl-4 last:pr-4';
const rotulo = 'text-[11px] uppercase tracking-wider text-nh-muted';

function DialogoAnulacion({ p, onCerrar, onHecho }: { p: PreventaDetalle; onCerrar: () => void; onHecho: () => void }) {
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const anular = async () => {
    if (enviando) return;
    const d = AnulacionPreventa.safeParse({ motivo });
    if (!d.success) {
      setError(erroresPorCampo(d.error.issues).motivo ?? 'Revise el motivo');
      return;
    }
    setEnviando(true);
    try {
      await api(`/ventas/preventas/${p.id}/anulacion`, { metodo: 'POST', cuerpo: d.data });
      onHecho();
    } catch (e) {
      setError(erroresDeApi(e).general ?? 'No fue posible anular');
      setEnviando(false);
    }
  };

  return (
    <Dialogo
      icono={<Ban size={18} />}
      titulo={`Anular el ticket ${p.codigoTicket}`}
      descripcion="La caja ya no podrá cobrarlo. No afecta el inventario: la preventa nunca lo descontó."
      onCerrar={onCerrar}
      bloqueado={enviando}
      pie={
        <>
          <Boton variante="secundario" onClick={onCerrar} disabled={enviando}>
            Cancelar
          </Boton>
          <Boton variante="peligro" onClick={() => void anular()} cargando={enviando}>
            Anular
          </Boton>
        </>
      }
    >
      <AreaTexto etiqueta="Motivo" data-autofocus rows={3} value={motivo} error={error ?? undefined} placeholder="Ej.: el cliente desistió de la compra" onChange={(e) => setMotivo(e.target.value)} />
    </Dialogo>
  );
}

/** RF-14a · Ticket de preventa: código para la caja, pedido liquidado y acciones según estado y rol. */
export function DetallePreventa({ id, nueva = false }: { id: string; nueva?: boolean }) {
  const { tienePermiso } = useSesion();
  const pv = useRecurso(UUID.test(id) ? `/ventas/preventas/${id}` : null, PreventaDetalle);
  const [anulando, setAnulando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const imprimir = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    if (nueva && pv.datos) imprimir.current?.focus();
  }, [nueva, pv.datos]);

  if (!UUID.test(id) || (pv.error && !pv.datos)) {
    return (
      <div className="mx-auto max-w-xl pt-10">
        <Card icono={<ReceiptText size={20} strokeWidth={1.75} />} titulo="Preventa no encontrada" descripcion={pv.error ?? 'La dirección no corresponde a una preventa.'} />
      </div>
    );
  }
  const p = pv.datos;
  if (!p) return <Cargando mensaje="Cargando preventa…" />;
  const e = ESTADOS_PREVENTA[p.estado];
  const abierta = p.estado === 'ABIERTA';
  const faltantes = abierta ? p.lineasDetalle.filter((l) => Number(l.disponibleBase) < Number(l.cantidadBase)) : [];

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Ventas y POS', href: '/ventas' }, { titulo: 'Preventas', href: '/ventas/preventas' }, { titulo: p.codigoTicket }]} />
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold text-nh-strong">
            Preventa <span className="font-mono">{p.codigoTicket}</span>
            <Badge tono={e.tono}>{e.etiqueta}</Badge>
            {p.descuentoAutorizado && (
              <Badge tono="alerta">
                <KeyRound size={11} className="mr-1 inline" aria-hidden />
                Descuento autorizado
              </Badge>
            )}
          </h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">
            {p.vendedor.nombre} · {p.sucursal.nombre} · {formatoFechaHora(p.creadoEn)}
            {p.cotizacion && (
              <>
                {' · de la cotización '}
                <Link href={`/ventas/cotizaciones/${p.cotizacion.id}`} className="font-mono hover:underline">
                  {p.cotizacion.numero}
                </Link>
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {abierta && (
            <Link ref={imprimir} href={`/imprimir/preventa/${p.id}`} className="inline-flex rounded-md focus-visible:outline-2 focus-visible:outline-nh-primary-bright">
              <Boton icono={<Printer size={15} />} tabIndex={-1}>
                Imprimir ticket
              </Boton>
            </Link>
          )}
          {p.permisos.cobrar && (
            <Link href={`/caja/pos?ticket=${p.codigoTicket}`} className="inline-flex">
              <Boton icono={<ScanBarcode size={15} />} tabIndex={-1}>
                Cobrar en caja
              </Boton>
            </Link>
          )}
          {tienePermiso('cotizaciones:crear') && (
            <Link href="/ventas/preventas/nueva" className="inline-flex">
              <Boton variante="secundario" icono={<Plus size={15} />} tabIndex={-1}>
                Nueva preventa
              </Boton>
            </Link>
          )}
          {p.permisos.anular && (
            <Boton variante="secundario" icono={<Ban size={15} />} onClick={() => setAnulando(true)}>
              Anular
            </Boton>
          )}
        </div>
      </header>

      {nueva && abierta && !aviso && (
        <Alerta tono="exito" icono={<CheckCircle2 size={15} />}>
          Ticket generado. Imprímalo y entréguelo al cliente para que pague en caja.
        </Alerta>
      )}
      {aviso && (
        <Alerta tono="exito" icono={<CheckCircle2 size={15} />}>
          {aviso}
        </Alerta>
      )}
      {faltantes.length > 0 && (
        <Alerta tono="alerta">
          Ya no alcanza el disponible de {faltantes.map((l) => l.sku).join(', ')}: la caja no podrá cobrar esas cantidades. Ajuste el pedido con una nueva preventa.
        </Alerta>
      )}
      {p.estado === 'VENCIDA' && <Alerta tono="alerta">El ticket venció sin cobrarse. Genere una nueva preventa si el cliente aún la quiere.</Alerta>}
      {p.anulacion && (
        <Alerta tono="info" icono={<Ban size={15} />}>
          Anulada por {p.anulacion.por} el {formatoFechaHora(p.anulacion.en)}: {p.anulacion.motivo}
        </Alerta>
      )}

      <div className="grid gap-5 lg:grid-cols-3">
        <Card titulo="Ticket para la caja" className="lg:col-span-1">
          <div className="flex flex-col items-center gap-2">
            <div className={cn('rounded bg-white p-2', !abierta && 'opacity-40')}>
              <CodigoBarrasSvg codigo={p.codigoTicket} altoMm={14} anchoMm={58} textoPt={9} className="h-auto w-full max-w-260px" />
            </div>
            <p className="flex items-center gap-1.5 text-[12px] text-nh-muted">
              <Clock size={13} aria-hidden />
              {abierta ? vencimientoTicket(p.expiraEn) : p.cobradaEn ? `Cobrada ${formatoFechaHora(p.cobradaEn)}` : `Vigencia hasta ${formatoFechaHora(p.expiraEn)}`}
            </p>
          </div>
        </Card>
        <Card titulo="Cliente" className="lg:col-span-2">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <p className={rotulo}>Factura a nombre de</p>
              {p.cliente ? (
                <>
                  <Link href={`/ventas/clientes/${p.cliente.id}`} className="font-medium text-nh-strong hover:underline">
                    {p.cliente.razonSocial}
                  </Link>
                  <p className="font-mono text-[11px] text-nh-muted">{p.cliente.identificacion}</p>
                </>
              ) : (
                <p className="text-nh-text">Consumidor final (se puede identificar en caja)</p>
              )}
            </div>
            {p.observaciones && (
              <div>
                <p className={rotulo}>Nota para la caja</p>
                <p className="flex items-start gap-1.5 text-[12px] text-nh-text">
                  <StickyNote size={13} className="mt-0.5 shrink-0 text-nh-warning" aria-hidden />
                  {p.observaciones}
                </p>
              </div>
            )}
          </div>
        </Card>
      </div>

      <Card titulo="Pedido" descripcion={`${p.lineas} ${p.lineas === 1 ? 'producto' : 'productos'}`}>
        <div className="-mx-4 overflow-x-auto">
          <table className="w-full min-w-760px text-left text-[12px] tabular-nums">
            <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
              <tr>
                <th scope="col" className={th}>Producto</th>
                <th scope="col" className={th}>Bodega</th>
                <th scope="col" className={cn(th, 'text-right')}>Cantidad</th>
                <th scope="col" className={cn(th, 'text-right')}>Descuentos</th>
                <th scope="col" className={cn(th, 'text-right')}>Precio con IVA</th>
                <th scope="col" className={cn(th, 'text-right')}>Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-nh-border">
              {p.lineasDetalle.map((l) => {
                const falta = abierta && Number(l.disponibleBase) < Number(l.cantidadBase);
                return (
                  <tr key={l.id} className={cn('text-nh-text', falta && 'bg-nh-warning/10')}>
                    <td className={cn(td, 'max-w-280px')}>
                      <span className="font-mono font-semibold text-nh-strong">{l.sku}</span>
                      <p className="truncate text-[11px] text-nh-muted">{l.nombre}</p>
                    </td>
                    <td className={cn(td, 'text-[11px]')}>{l.bodega.nombre}</td>
                    <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>
                      {formatoCantidad(l.cantidad)} {l.unidad}
                      {abierta && <span className={cn('block text-[10px]', falta ? 'text-nh-warning' : 'text-nh-muted')}>disp. {formatoCantidad(l.disponibleBase)}</span>}
                    </td>
                    <td className={cn(td, 'whitespace-nowrap text-right font-mono text-[11px]')}>
                      {Number(l.descuentoVolumenPct) > 0 && <span className="block">vol. {formatoPorcentaje(l.descuentoVolumenPct)}</span>}
                      {Number(l.descuentoManualPct) > 0 && <span className="block">man. {formatoPorcentaje(l.descuentoManualPct)}</span>}
                      {Number(l.descuentoVolumenPct) === 0 && Number(l.descuentoManualPct) === 0 && '—'}
                    </td>
                    <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>{formatoPesos(l.precioUnitarioConIva)}</td>
                    <td className={cn(td, 'whitespace-nowrap text-right font-mono font-semibold text-nh-strong')}>{formatoPesos(l.total)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <KpiRow
        items={[
          { etiqueta: 'Subtotal sin IVA', valor: formatoPesos(p.subtotal) },
          { etiqueta: 'IVA', valor: formatoPesos(p.impuestos) },
          { etiqueta: 'Total a pagar', valor: formatoPesos(p.total) },
        ]}
      />

      {anulando && (
        <DialogoAnulacion
          p={p}
          onCerrar={() => setAnulando(false)}
          onHecho={() => {
            setAnulando(false);
            setAviso('Ticket anulado.');
            void pv.recargar();
          }}
        />
      )}
    </div>
  );
}