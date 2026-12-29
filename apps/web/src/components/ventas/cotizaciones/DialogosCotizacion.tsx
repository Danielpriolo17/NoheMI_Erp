'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, ArrowRightLeft, Ban, CheckCircle2, Clock, Printer, Send, Ticket } from 'lucide-react';
import {
  AnulacionCotizacion, CotizacionEmitida, type CotizacionDetalle, ConversionCotizacion, EmisionCotizacion, PreventaCreada, VistaConversion,
  contextoDescuentosCotizacion,
} from '@nohemi/contracts';
import { Alerta, AreaTexto, Boton, Campo, Casilla, Dialogo, cn } from '@nohemi/ui';
import { useRecurso } from '@/hooks/useRecurso';
import { ErrorApi, api } from '@/lib/api';
import { useAutorizacionSupervisor } from '@/lib/autorizacion/AutorizacionProvider';
import { formatoCantidad } from '@/lib/catalogo';
import { normalizarNumero } from '@/lib/compras';
import { fechaCotizacion } from '@/lib/cotizaciones';
import { formatoPesos } from '@/lib/formato';
import { erroresDeApi, erroresPorCampo } from '@/lib/formularios';
import { formatoFechaHora } from '@/lib/inventario';

/**
 * Emisión: vigencia desde hoy, reserva temporal opcional y, si hay descuentos por encima del libre,
 * la autorización del supervisor atada a esos descuentos exactos.
 */
export function DialogoEmision({ c, reservaHorasMax, onCerrar, onHecho }: { c: CotizacionDetalle; reservaHorasMax: number; onCerrar: () => void; onHecho: () => void }) {
  const solicitarAutorizacion = useAutorizacionSupervisor();
  const [reservar, setReservar] = useState(false);
  const [horas, setHoras] = useState(String(Math.min(24, reservaHorasMax)));
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const emitir = async () => {
    if (enviando) return;
    const d = EmisionCotizacion.safeParse({ reservaHoras: reservar ? horas : 0 });
    if (!d.success) {
      setError(erroresPorCampo(d.error.issues).reservaHoras ?? 'Revise las horas de reserva');
      return;
    }
    setError(null);
    setEnviando(true);
    let aprobacionId: string | null = null;
    if (c.requiereAutorizacion) {
      const a = await solicitarAutorizacion({
        accion: 'venta:descuento_extra',
        recursoTipo: 'cotizacion',
        recursoId: c.id,
        contexto: contextoDescuentosCotizacion(c.id, c.lineas),
        motivo: `Descuento especial en la cotización ${c.numero}`,
        resumen: `${c.numero} · ${c.cliente.razonSocial} · ${formatoPesos(c.total)}`,
      });
      if (!a) {
        setEnviando(false);
        return;
      }
      aprobacionId = a.id;
    }
    try {
      await api(`/ventas/cotizaciones/${c.id}/emision`, { metodo: 'POST', cuerpo: { ...d.data, aprobacionId }, esquema: CotizacionEmitida });
      onHecho();
    } catch (e) {
      setError(erroresDeApi(e).general ?? 'No fue posible emitir la cotización');
      setEnviando(false);
    }
  };

  const hasta = new Date();
  hasta.setDate(hasta.getDate() + c.vigenciaDias);
  return (
    <Dialogo
      icono={<Send size={18} />}
      titulo={`Emitir la cotización ${c.numero}`}
      descripcion={`Se liquida con los precios de hoy y queda válida hasta el ${hasta.toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' })}. Ya emitida no se puede editar.`}
      onCerrar={onCerrar}
      bloqueado={enviando}
      pie={
        <>
          <Boton variante="secundario" onClick={onCerrar} disabled={enviando}>
            Cancelar
          </Boton>
          <Boton onClick={() => void emitir()} cargando={enviando}>
            {c.requiereAutorizacion ? 'Autorizar y emitir' : 'Emitir'}
          </Boton>
        </>
      }
    >
      <div className="space-y-3">
        {error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{error}</Alerta>}
        {c.requiereAutorizacion && (
          <Alerta tono="alerta">Hay descuentos por encima del {formatoCantidad(c.descuentoLibrePct)} % libre: un supervisor debe autorizarlos con su PIN o contraseña.</Alerta>
        )}
        {reservaHorasMax > 0 ? (
          <div className="space-y-2 rounded-md border border-nh-border p-3">
            <Casilla
              etiqueta="Reservar el inventario mientras el cliente decide"
              descripcion="Las unidades pasan de disponibles a reservadas en su bodega y vuelven solas al vencer la reserva. Los kits no se reservan."
              checked={reservar}
              onChange={(e) => setReservar(e.target.checked)}
            />
            {reservar && (
              <Campo
                etiqueta="Horas de reserva"
                inputMode="numeric"
                value={horas}
                ayuda={`Máximo ${reservaHorasMax} horas`}
                onChange={(e) => setHoras(e.target.value.replace(/\D/g, ''))}
                className="max-w-40 [&_input]:font-mono"
              />
            )}
          </div>
        ) : (
          <p className="text-[12px] text-nh-muted">Las reservas temporales de inventario están desactivadas en los parámetros.</p>
        )}
      </div>
    </Dialogo>
  );
}

/**
 * RF-13 · Conversión total o parcial a preventa en un solo paso. Vencida, obliga a aceptar los
 * precios de hoy. El resultado es el ticket que el cliente presenta en caja.
 */
export function DialogoConversion({ c, onCerrar, onHecho }: { c: CotizacionDetalle; onCerrar: () => void; onHecho: () => void }) {
  const vista = useRecurso(`/ventas/cotizaciones/${c.id}/conversion`, VistaConversion);
  const [elegidas, setElegidas] = useState<Record<string, { activa: boolean; cantidad: string }>>({});
  const [acepto, setAcepto] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [preventa, setPreventa] = useState<PreventaCreada | null>(null);

  useEffect(() => {
    if (vista.datos) setElegidas(Object.fromEntries(vista.datos.lineas.map((l) => [l.lineaId, { activa: true, cantidad: l.pendiente }])));
  }, [vista.datos]);

  const v = vista.datos;
  const convertir = async () => {
    if (!v || enviando) return;
    const d = ConversionCotizacion.safeParse({
      lineas: v.lineas.filter((l) => elegidas[l.lineaId]?.activa).map((l) => ({ lineaId: l.lineaId, cantidad: normalizarNumero(elegidas[l.lineaId]?.cantidad ?? '') })),
      recalcular: v.vencida,
    });
    if (!d.success) {
      setError(d.error.issues[0]?.message ?? 'Revise las cantidades');
      return;
    }
    if (v.vencida && !acepto) {
      setError('Acepte liquidar con los precios vigentes de hoy');
      return;
    }
    setError(null);
    setEnviando(true);
    try {
      setPreventa(await api(`/ventas/cotizaciones/${c.id}/conversion`, { metodo: 'POST', cuerpo: d.data, esquema: PreventaCreada }));
    } catch (e) {
      setError(e instanceof ErrorApi ? e.message : (erroresDeApi(e).general ?? 'No fue posible convertir'));
    }
    setEnviando(false);
  };

  if (preventa) {
    return (
      <Dialogo
        icono={<Ticket size={18} />}
        titulo="Preventa generada"
        descripcion="El cliente presenta este código en cualquier caja de la sede para pagar."
        onCerrar={onHecho}
        pie={
          <>
            <a href={`/imprimir/preventa/${preventa.id}`} className="inline-flex">
              <Boton variante="secundario" icono={<Printer size={15} />} tabIndex={-1}>
                Imprimir ticket
              </Boton>
            </a>
            <Boton onClick={onHecho}>Listo</Boton>
          </>
        }
      >
        <div className="space-y-3 text-center">
          <p className="font-mono text-3xl font-bold tracking-widest text-nh-strong">{preventa.codigoTicket}</p>
          <p className="text-[13px] text-nh-text">
            Total estimado <span className="font-mono font-semibold text-nh-strong">{formatoPesos(preventa.total)}</span>
          </p>
          <p className="flex items-center justify-center gap-1 text-[12px] text-nh-muted">
            <Clock size={13} aria-hidden /> Espera cobro hasta {formatoFechaHora(preventa.expiraEn)}
          </p>
          {preventa.recalculada && <Alerta tono="info">Se liquidó con los precios vigentes porque la cotización estaba vencida.</Alerta>}
        </div>
      </Dialogo>
    );
  }

  return (
    <Dialogo
      icono={<ArrowRightLeft size={18} />}
      titulo={`Convertir ${c.numero} en preventa`}
      descripcion="Elija qué productos y cuántas unidades lleva el cliente ahora; lo demás queda pendiente en la cotización."
      onCerrar={onCerrar}
      bloqueado={enviando}
      className="sm:max-w-3xl"
      pie={
        <>
          <Boton variante="secundario" onClick={onCerrar} disabled={enviando}>
            Cancelar
          </Boton>
          <Boton onClick={() => void convertir()} cargando={enviando} disabled={!v}>
            Generar preventa
          </Boton>
        </>
      }
    >
      <div className="space-y-3">
        {(error || vista.error) && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{error ?? vista.error}</Alerta>}
        {v?.vencida && (
          <Alerta tono="alerta" icono={<AlertTriangle size={15} />}>
            La cotización venció el {fechaCotizacion(v.vigenteHasta)}. Para llevarla a caja se liquida con los precios de hoy.
          </Alerta>
        )}
        {v && (
          <div className="-mx-1 overflow-x-auto">
            <table className="w-full min-w-620px text-left text-[12px] tabular-nums">
              <thead className="border-b border-nh-border text-[11px] uppercase tracking-wider text-nh-muted">
                <tr>
                  <th className="px-1 py-1.5 font-medium">Producto</th>
                  <th className="px-1 py-1.5 text-right font-medium">Pendiente</th>
                  <th className="px-1 py-1.5 text-right font-medium">Disponible</th>
                  <th className="px-1 py-1.5 text-right font-medium">Precio con IVA</th>
                  <th className="w-28 px-1 py-1.5 text-right font-medium">Lleva</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-nh-border">
                {v.lineas.map((l) => {
                  const e = elegidas[l.lineaId];
                  const llevaBase = Number(normalizarNumero(e?.cantidad ?? '0')) * Number(l.factor);
                  const faltaStock = e?.activa && llevaBase > Number(l.disponibleBase);
                  return (
                    <tr key={l.lineaId} className={cn('text-nh-text', !e?.activa && 'opacity-50')}>
                      <td className="px-1 py-1.5">
                        <label className="flex items-start gap-2">
                          <input
                            type="checkbox"
                            checked={e?.activa ?? false}
                            onChange={(ev) => setElegidas((x) => ({ ...x, [l.lineaId]: { cantidad: x[l.lineaId]?.cantidad ?? l.pendiente, activa: ev.target.checked } }))}
                            className="mt-0.5 accent-nh-primary"
                          />
                          <span>
                            <span className="font-mono font-semibold text-nh-strong">{l.sku}</span>
                            <span className="block text-[11px] text-nh-muted">
                              {l.nombre} · {l.bodega.nombre}
                            </span>
                            {faltaStock && <span className="block text-[11px] text-nh-warning">Sin existencias suficientes: la caja no podrá cobrar todo</span>}
                            {l.errorVigente && <span className="block text-[11px] text-nh-danger">{l.errorVigente}</span>}
                          </span>
                        </label>
                      </td>
                      <td className="px-1 py-1.5 text-right font-mono">
                        {formatoCantidad(l.pendiente)} {l.unidad}
                      </td>
                      <td className="px-1 py-1.5 text-right font-mono">{formatoCantidad(Number(l.disponibleBase) / Number(l.factor))}</td>
                      <td className="whitespace-nowrap px-1 py-1.5 text-right font-mono">
                        {v.vencida ? (
                          <>
                            <span className="text-nh-muted line-through">{formatoPesos(l.precioCotizadoConIva)}</span>
                            <span className="block font-semibold text-nh-strong">{l.precioVigenteConIva ? formatoPesos(l.precioVigenteConIva) : '—'}</span>
                          </>
                        ) : (
                          formatoPesos(l.precioCotizadoConIva)
                        )}
                      </td>
                      <td className="px-1 py-1.5">
                        <label htmlFor={`lleva-${l.lineaId}`} className="sr-only">
                          Cantidad de {l.sku} que lleva
                        </label>
                        <input
                          id={`lleva-${l.lineaId}`}
                          inputMode="decimal"
                          disabled={!e?.activa}
                          value={e?.cantidad ?? ''}
                          onChange={(ev) => setElegidas((x) => ({ ...x, [l.lineaId]: { activa: true, cantidad: ev.target.value } }))}
                          className="h-8 w-full rounded border border-nh-border bg-nh-canvas px-2 text-right font-mono text-[12px] text-nh-strong outline-none focus:border-nh-primary-bright disabled:opacity-50"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {v?.vencida && <Casilla etiqueta="Acepto liquidar con los precios vigentes de hoy" checked={acepto} onChange={(e) => setAcepto(e.target.checked)} />}
        {v && (
          <p className="text-[12px] text-nh-muted">
            El ticket espera cobro {v.horasPreventa} horas. Lo reservado para estas unidades vuelve al disponible y la caja lo descuenta al cobrar. El flete se liquida con el
            despacho.
          </p>
        )}
      </div>
    </Dialogo>
  );
}

/** Anular (o descartar un borrador) siempre con motivo; lo reservado vuelve al disponible. */
export function DialogoAnulacion({ c, onCerrar, onHecho }: { c: CotizacionDetalle; onCerrar: () => void; onHecho: () => void }) {
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const borrador = c.estado === 'BORRADOR';

  const anular = async () => {
    if (enviando) return;
    const d = AnulacionCotizacion.safeParse({ motivo });
    if (!d.success) {
      setError(erroresPorCampo(d.error.issues).motivo ?? 'Revise el motivo');
      return;
    }
    setEnviando(true);
    try {
      await api(`/ventas/cotizaciones/${c.id}/anulacion`, { metodo: 'POST', cuerpo: d.data });
      onHecho();
    } catch (e) {
      setError(erroresDeApi(e).general ?? 'No fue posible anular');
      setEnviando(false);
    }
  };

  return (
    <Dialogo
      icono={<Ban size={18} />}
      titulo={borrador ? `Descartar el borrador ${c.numero}` : `Anular la cotización ${c.numero}`}
      descripcion={
        borrador
          ? 'El borrador queda anulado y no se puede recuperar; el número no se reutiliza.'
          : 'Lo pendiente deja de poder convertirse y lo reservado vuelve al disponible. Las preventas ya generadas siguen su curso.'
      }
      onCerrar={onCerrar}
      bloqueado={enviando}
      pie={
        <>
          <Boton variante="secundario" onClick={onCerrar} disabled={enviando}>
            Cancelar
          </Boton>
          <Boton variante="peligro" onClick={() => void anular()} cargando={enviando}>
            {borrador ? 'Descartar' : 'Anular'}
          </Boton>
        </>
      }
    >
      <AreaTexto etiqueta="Motivo" data-autofocus rows={3} value={motivo} error={error ?? undefined} onChange={(e) => setMotivo(e.target.value)} />
    </Dialogo>
  );
}

/** Confirmación tras emitir o anular. */
export function AvisoExito({ texto }: { texto: string }) {
  return (
    <Alerta tono="exito" icono={<CheckCircle2 size={15} />}>
      {texto}
    </Alerta>
  );
}