'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRightLeft, Ban, Copy, FileText, Lock, Mail, MessageCircle, Pencil, Printer, Send, Ticket } from 'lucide-react';
import { CotizacionCreada, CotizacionDetalle, OpcionesCotizacion } from '@nohemi/contracts';
import { Alerta, Badge, Boton, Card, KpiRow, cn } from '@nohemi/ui';
import { Cargando } from '@/components/comun/Cargando';
import { Migas } from '@/components/comun/Migas';
import { InsigniaCredito } from '@/components/ventas/clientes/EstadoCreditoCliente';
import { useRecurso } from '@/hooks/useRecurso';
import { api } from '@/lib/api';
import { formatoCantidad, formatoPorcentaje } from '@/lib/catalogo';
import { ESTADOS_COTIZACION, enlaceCorreo, enlaceWhatsapp, fechaCotizacion, resumenParaEnviar } from '@/lib/cotizaciones';
import { formatoPesos } from '@/lib/formato';
import { erroresDeApi } from '@/lib/formularios';
import { formatoFechaHora } from '@/lib/inventario';
import { AvisoExito, DialogoAnulacion, DialogoConversion, DialogoEmision } from './DialogosCotizacion';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const th = 'px-2 py-2 font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-top first:pl-4 last:pr-4';
const rotulo = 'text-[11px] uppercase tracking-wider text-nh-muted';

const ESTADO_PREVENTA = { ABIERTA: 'Espera cobro', COBRADA: 'Cobrada', ANULADA: 'Anulada', VENCIDA: 'Vencida' } as const;

/** RF-13 · Cotización: documento, acciones según estado y rol, y trazabilidad hacia preventa y factura. */
export function DetalleCotizacion({ id }: { id: string }) {
  const router = useRouter();
  const cot = useRecurso(UUID.test(id) ? `/ventas/cotizaciones/${id}` : null, CotizacionDetalle);
  const opciones = useRecurso('/ventas/cotizaciones/opciones', OpcionesCotizacion);
  const [dialogo, setDialogo] = useState<'emitir' | 'convertir' | 'anular' | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!UUID.test(id) || (cot.error && !cot.datos)) {
    return (
      <div className="mx-auto max-w-xl pt-10">
        <Card icono={<FileText size={20} strokeWidth={1.75} />} titulo="Cotización no encontrada" descripcion={cot.error ?? 'La dirección no corresponde a una cotización.'} />
      </div>
    );
  }
  const c = cot.datos;
  if (!c) return <Cargando mensaje="Cargando cotización…" />;
  const e = ESTADOS_COTIZACION[c.estado];
  const recargar = () => void cot.recargar();
  const terminar = (texto: string) => {
    setDialogo(null);
    setAviso(texto);
    recargar();
  };

  const enviar = async (canal: 'WHATSAPP' | 'CORREO') => {
    const texto = resumenParaEnviar(c);
    const destino = canal === 'WHATSAPP' ? (c.obra?.telefono ?? c.cliente.telefono) : c.cliente.email;
    window.open(canal === 'WHATSAPP' ? enlaceWhatsapp(destino, texto) : enlaceCorreo(destino, `Cotización ${c.numero}`, texto), '_blank', 'noopener');
    try {
      await api(`/ventas/cotizaciones/${c.id}/envios`, { metodo: 'POST', cuerpo: { canal, destino } });
      recargar();
    } catch (err) {
      setError(erroresDeApi(err).general ?? 'No fue posible registrar el envío');
    }
  };

  const duplicar = async () => {
    try {
      const r = await api(`/ventas/cotizaciones/${c.id}/duplicado`, { metodo: 'POST', esquema: CotizacionCreada });
      router.push(`/ventas/cotizaciones/${r.id}/editar`);
    } catch (err) {
      setError(erroresDeApi(err).general ?? 'No fue posible duplicar');
    }
  };

  const pendiente = c.lineas.some((l) => Number(l.pendienteBase) > 0);
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Ventas y POS', href: '/ventas' }, { titulo: 'Cotizaciones', href: '/ventas/cotizaciones' }, { titulo: c.numero }]} />
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold text-nh-strong">
            <span className="font-mono">{c.numero}</span>
            <Badge tono={e.tono}>{e.etiqueta}</Badge>
            {c.reservaVigente && <Badge tono="primario">Inventario reservado</Badge>}
          </h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">
            {c.vendedor.nombre} · {c.sucursal.nombre} · lista {c.lista.nombre} · creada {formatoFechaHora(c.creadoEn)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {c.permisos.editar && (
            <Link href={`/ventas/cotizaciones/${c.id}/editar`} className="inline-flex">
              <Boton variante="secundario" icono={<Pencil size={15} />} tabIndex={-1}>
                Editar
              </Boton>
            </Link>
          )}
          {c.permisos.emitir && (
            <Boton icono={<Send size={15} />} onClick={() => setDialogo('emitir')}>
              Emitir
            </Boton>
          )}
          {c.permisos.convertir && pendiente && (
            <Boton icono={<ArrowRightLeft size={15} />} onClick={() => setDialogo('convertir')}>
              Convertir en preventa
            </Boton>
          )}
          {c.estado !== 'BORRADOR' && (
            <Link href={`/imprimir/cotizacion/${c.id}`} className="inline-flex">
              <Boton variante="secundario" icono={<Printer size={15} />} tabIndex={-1}>
                Imprimir o PDF
              </Boton>
            </Link>
          )}
          {c.permisos.enviar && (
            <>
              <Boton variante="secundario" icono={<MessageCircle size={15} />} onClick={() => void enviar('WHATSAPP')}>
                WhatsApp
              </Boton>
              <Boton variante="secundario" icono={<Mail size={15} />} onClick={() => void enviar('CORREO')}>
                Correo
              </Boton>
            </>
          )}
          {c.permisos.duplicar && (
            <Boton variante="secundario" icono={<Copy size={15} />} onClick={() => void duplicar()}>
              Duplicar
            </Boton>
          )}
          {c.permisos.anular && (
            <Boton variante="secundario" icono={<Ban size={15} />} onClick={() => setDialogo('anular')}>
              {c.estado === 'BORRADOR' ? 'Descartar' : 'Anular'}
            </Boton>
          )}
        </div>
      </header>

      {aviso && <AvisoExito texto={aviso} />}
      {error && <Alerta tono="peligro">{error}</Alerta>}
      {c.estado === 'BORRADOR' && c.requiereAutorizacion && (
        <Alerta tono="alerta" icono={<Lock size={15} />}>
          Hay descuentos por encima del {formatoPorcentaje(c.descuentoLibrePct)} libre: al emitir, un supervisor deberá autorizarlos.
        </Alerta>
      )}
      {c.estado === 'VENCIDA' && (
        <Alerta tono="alerta">Venció el {fechaCotizacion(c.vigenteHasta)}. Puede convertirla liquidando con los precios de hoy, o duplicarla para emitir una nueva.</Alerta>
      )}
      {c.anulacion && (
        <Alerta tono="info" icono={<Ban size={15} />}>
          Anulada por {c.anulacion.por} el {formatoFechaHora(c.anulacion.en)}: {c.anulacion.motivo}
        </Alerta>
      )}

      <div className="grid gap-5 lg:grid-cols-3">
        <Card titulo="Cliente" className="lg:col-span-2">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <p className={rotulo}>Cliente</p>
              <Link href={`/ventas/clientes/${c.cliente.id}`} className="font-medium text-nh-strong hover:underline">
                {c.cliente.razonSocial}
              </Link>
              <p className="font-mono text-[11px] text-nh-muted">
                {c.cliente.tipoIdentificacion === 'NIT' ? 'NIT ' : `${c.cliente.tipoIdentificacion} `}
                {c.cliente.identificacion}
              </p>
              <p className="text-[12px] text-nh-text">{[c.cliente.telefono, c.cliente.email].filter(Boolean).join(' · ') || '—'}</p>
              <InsigniaCredito estado={c.cliente.estadoCredito} className="mt-1 inline-block" />
            </div>
            <div>
              <p className={rotulo}>Entrega</p>
              {c.obra ? (
                <>
                  <p className="font-medium text-nh-strong">{c.obra.nombreObra}</p>
                  <p className="text-[12px] text-nh-text">{[c.obra.direccion, c.obra.ciudad].filter(Boolean).join(', ')}</p>
                  {(c.obra.contacto || c.obra.telefono) && <p className="text-[12px] text-nh-muted">{[c.obra.contacto, c.obra.telefono].filter(Boolean).join(' · ')}</p>}
                </>
              ) : (
                <p className="text-[12px] text-nh-text">{[c.cliente.direccion, c.cliente.ciudad].filter(Boolean).join(', ') || 'Dirección principal del cliente'}</p>
              )}
            </div>
          </div>
        </Card>
        <Card titulo="Vigencia">
          <dl className="space-y-2 text-[12px]">
            <div>
              <dt className={rotulo}>{c.estado === 'BORRADOR' ? 'Vigencia al emitir' : 'Válida hasta'}</dt>
              <dd className={cn('font-mono text-[13px] font-semibold', c.estado === 'VENCIDA' ? 'text-nh-danger' : 'text-nh-strong')}>
                {c.estado === 'BORRADOR' ? `${c.vigenciaDias} días` : fechaCotizacion(c.vigenteHasta)}
              </dd>
            </div>
            {c.reservaHasta && (
              <div>
                <dt className={rotulo}>Reserva de inventario</dt>
                <dd className="text-nh-text">{c.reservaVigente ? `Hasta ${formatoFechaHora(c.reservaHasta)}` : `Liberada (venció ${formatoFechaHora(c.reservaHasta)})`}</dd>
              </div>
            )}
            {c.aprobacion && (
              <div>
                <dt className={rotulo}>Descuentos autorizados por</dt>
                <dd className="text-nh-text">
                  {c.aprobacion.aprobador} · {formatoFechaHora(c.aprobacion.en)}
                </dd>
              </div>
            )}
            {c.enviadaEn && (
              <div>
                <dt className={rotulo}>Enviada al cliente</dt>
                <dd className="text-nh-text">{formatoFechaHora(c.enviadaEn)}</dd>
              </div>
            )}
          </dl>
        </Card>
      </div>

      <Card icono={<FileText size={20} strokeWidth={1.75} />} titulo="Productos">
        <div className="-mx-4 overflow-x-auto">
          <table className="w-full min-w-860px text-left text-[12px] tabular-nums">
            <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
              <tr>
                <th scope="col" className={th}>Producto</th>
                <th scope="col" className={cn(th, 'text-right')}>Cantidad</th>
                <th scope="col" className={cn(th, 'text-right')}>Descuentos</th>
                <th scope="col" className={cn(th, 'text-right')}>Precio con IVA</th>
                <th scope="col" className={cn(th, 'text-right')}>Total</th>
                {c.estado !== 'BORRADOR' && <th scope="col" className={cn(th, 'text-right')}>Convertido</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-nh-border">
              {c.lineas.map((l) => {
                const factor = Number(l.factor);
                const convertido = Number(l.cantidadConvertidaBase) / factor;
                return (
                  <tr key={l.id} className="text-nh-text">
                    <td className={td}>
                      <span className="font-mono font-semibold text-nh-strong">{l.sku}</span>
                      <p className="text-[11px] text-nh-muted">
                        {l.nombre}
                        {l.bodega ? ` · ${l.bodega.nombre}` : ''}
                      </p>
                      {Number(l.cantidadReservadaBase) > 0 && c.reservaVigente && (
                        <p className="text-[10px] text-nh-primary-bright">
                          {formatoCantidad(l.cantidadReservadaBase)} {l.unidadBase} reservadas
                        </p>
                      )}
                    </td>
                    <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>
                      {formatoCantidad(l.cantidad)} {l.unidad}
                    </td>
                    <td className={cn(td, 'whitespace-nowrap text-right font-mono text-[11px]')}>
                      {Number(l.descuentoVolumenPct) > 0 && <span className="block">Vol. {formatoPorcentaje(l.descuentoVolumenPct)}</span>}
                      {Number(l.descuentoManualPct) > 0 && <span className="block">Man. {formatoPorcentaje(l.descuentoManualPct)}</span>}
                      {Number(l.descuentoVolumenPct) === 0 && Number(l.descuentoManualPct) === 0 && '—'}
                    </td>
                    <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>{formatoPesos(l.precioUnitarioConIva)}</td>
                    <td className={cn(td, 'whitespace-nowrap text-right font-mono font-semibold text-nh-strong')}>{formatoPesos(l.total)}</td>
                    {c.estado !== 'BORRADOR' && (
                      <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>
                        {convertido > 0 ? `${formatoCantidad(convertido)} de ${formatoCantidad(l.cantidad)}` : '—'}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <KpiRow
        items={[
          { etiqueta: 'Subtotal sin IVA', valor: formatoPesos(c.subtotal) },
          { etiqueta: 'IVA', valor: formatoPesos(c.impuestos) },
          { etiqueta: 'Flete', valor: formatoPesos(c.valorFlete) },
          { etiqueta: 'Total', valor: formatoPesos(c.total) },
        ]}
      />

      {(c.condiciones || c.observaciones) && (
        <div className="grid gap-5 md:grid-cols-2">
          {c.condiciones && (
            <Card titulo="Condiciones de entrega y flete">
              <p className="whitespace-pre-line text-[13px] text-nh-text">{c.condiciones}</p>
            </Card>
          )}
          {c.observaciones && (
            <Card titulo="Observaciones">
              <p className="whitespace-pre-line text-[13px] text-nh-text">{c.observaciones}</p>
            </Card>
          )}
        </div>
      )}

      {c.estado !== 'BORRADOR' && (
        <Card icono={<Ticket size={20} strokeWidth={1.75} />} titulo="Preventas y facturas" descripcion="Trazabilidad cotización → preventa → factura.">
          {c.preventas.length === 0 ? (
            <p className="py-4 text-center text-[13px] text-nh-muted">Aún no se ha convertido.</p>
          ) : (
            <ul className="-mx-4 divide-y divide-nh-border border-y border-nh-border">
              {c.preventas.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-2 text-[12px]">
                  <Link href={`/ventas/preventas/${p.id}`} className="font-mono text-[13px] font-semibold text-nh-strong hover:underline">
                    {p.codigoTicket}
                  </Link> 
                  <Badge tono={p.estado === 'COBRADA' ? 'exito' : p.estado === 'ABIERTA' ? 'primario' : 'neutro'}>{ESTADO_PREVENTA[p.estado]}</Badge>
                  <span className="text-nh-muted">
                    {formatoFechaHora(p.creadoEn)} · {p.vendedor}
                  </span>
                  <span className="ml-auto font-mono font-semibold text-nh-strong">{formatoPesos(p.total)}</span>
                  <span className="w-full text-[11px] text-nh-muted sm:w-auto">{p.factura ? `Factura ${p.factura}` : `Espera cobro hasta ${formatoFechaHora(p.expiraEn)}`}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {dialogo === 'emitir' && (
        <DialogoEmision c={c} reservaHorasMax={opciones.datos?.reservaHorasMax ?? 0} onCerrar={() => setDialogo(null)} onHecho={() => terminar('Cotización emitida: ya puede imprimirla o enviarla al cliente.')} />
      )}
      {dialogo === 'convertir' && <DialogoConversion c={c} onCerrar={() => setDialogo(null)} onHecho={() => terminar('Preventa generada.')} />}
      {dialogo === 'anular' && (
        <DialogoAnulacion c={c} onCerrar={() => setDialogo(null)} onHecho={() => terminar(c.estado === 'BORRADOR' ? 'Borrador descartado.' : 'Cotización anulada.')} />
      )}
    </div>
  );
}