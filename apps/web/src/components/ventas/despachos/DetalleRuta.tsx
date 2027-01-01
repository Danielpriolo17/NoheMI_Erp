'use client';

import { useState } from 'react';
import { AlertTriangle, Ban, CheckCircle2, ClipboardList, PackagePlus, Pencil, Printer, Route, Truck, Undo2, X } from 'lucide-react';
import { type CambioRuta, OpcionesDespacho, PendientesDespacho, RutaDetalle, type RutaDetalle as TipoRuta } from '@nohemi/contracts';
import { Alerta, AreaTexto, Badge, Boton, Campo, Card, Dialogo, Kbd, Selector, cn } from '@nohemi/ui';
import { DialogoConfirmacion } from '@/components/comun/DialogoConfirmacion';
import { Migas } from '@/components/comun/Migas';
import { useAtajos } from '@/hooks/UseAtajos';
import { useRecurso } from '@/hooks/useRecurso';
import { api } from '@/lib/api';
import { etiquetaCombo } from '@/lib/atajos';
import { ESTADOS_ENTREGA, ESTADOS_RUTA, formatoKg, formatoM3, hoyLocal, sumar } from '@/lib/despachos';
import { erroresDeApi } from '@/lib/formularios';
import { formatoFechaHora, formatoFechaSimple } from '@/lib/inventario';
import { MedidorCarga } from './MedidorCarga';

const th = 'px-2 py-2 font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-top first:pl-4 last:pr-4';
type Dialogos = 'datos' | 'agregar' | 'replanear' | 'anular' | null;

/**
 * RF-16 · Una planilla de ruta: mientras está planeada se cambian vehículo, conductor y entregas;
 * el cargue confirmado ocupa vehículo y conductor e imprime el manifiesto con el QR de cada
 * entrega. Portería valida entrega por entrega; con la última, la ruta queda en camino.
 */
export function DetalleRuta({ id }: { id: string }) {
  const ruta = useRecurso(`/despachos/rutas/${id}`, RutaDetalle);
  const r = ruta.datos;
  const opciones = useRecurso(r?.permisos.editar ? '/despachos/opciones' : null, OpcionesDespacho);
  const [dialogo, setDialogo] = useState<Dialogos>(null);
  const [error, setError] = useState<string | null>(null);
  const [enCurso, setEnCurso] = useState(false);

  const cuerpo = (x: TipoRuta, cambios: Partial<CambioRuta> = {}): CambioRuta => ({
    fecha: x.fecha,
    zonaId: x.zona?.id ?? null,
    vehiculoId: x.vehiculo.id,
    conductorId: x.conductor.id,
    observaciones: x.observaciones,
    salidaIds: x.entregasDetalle.map((e) => e.salidaId),
    ...cambios,
  });

  const guardar = async (cambios: Partial<CambioRuta>) => {
    if (!r) return;
    setError(null);
    await api(`/despachos/rutas/${id}`, { metodo: 'PUT', cuerpo: cuerpo(r, cambios), esquema: RutaDetalle });
    await ruta.recargar();
  };

  const accion = async (ruta_: string, cuerpo_?: object) => {
    setEnCurso(true);
    setError(null);
    try {
      await api(`/despachos/rutas/${id}/${ruta_}`, { metodo: 'POST', ...(cuerpo_ ? { cuerpo: cuerpo_ } : {}), esquema: RutaDetalle });
      await ruta.recargar();
      return true;
    } catch (e) {
      setError(erroresDeApi(e).general ?? 'No fue posible completar la acción');
      await ruta.recargar();
      return false;
    } finally {
      setEnCurso(false);
    }
  };

  const cargar = async () => {
    if (!r?.permisos.cargar) return;
    if (await accion('cargue')) window.open(`/imprimir/ruta/${id}`, '_blank', 'noopener');
  };

  useAtajos({ f9: () => void cargar() }, dialogo === null);

  if (ruta.error) {
    return (
      <div className="mx-auto max-w-xl pt-10">
        <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{ruta.error}</Alerta>
      </div>
    );
  }
  if (!r) return null;
  const carga = sumar(r.entregasDetalle);

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Ventas y POS', href: '/ventas' }, { titulo: 'Despachos y rutas', href: '/ventas/despachos?vista=rutas' }, { titulo: r.numero }]} />
      <header className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold text-nh-strong">
            <span className="font-mono">{r.numero}</span>
            <Badge tono={ESTADOS_RUTA[r.estado].tono}>{ESTADOS_RUTA[r.estado].etiqueta}</Badge>
          </h1>
          <p className="mt-1 text-[13px] text-nh-muted">
            {formatoFechaSimple(r.fecha)} · {r.sucursal.nombre} · {r.zona?.nombre ?? 'Varias zonas'} · {r.entregas} {r.entregas === 1 ? 'entrega' : 'entregas'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {r.permisos.editar && (
            <>
              <Boton variante="secundario" icono={<Pencil size={14} />} onClick={() => setDialogo('datos')}>
                Cambiar datos
              </Boton>
              <Boton variante="secundario" icono={<PackagePlus size={14} />} onClick={() => setDialogo('agregar')}>
                Agregar entregas
              </Boton>
            </>
          )}
          {(r.estado === 'PLANEADA' || r.estado === 'EN_CARGUE' || r.estado === 'EN_RUTA') && (
            <a href={`/imprimir/ruta/${id}`} target="_blank" rel="noreferrer" className="inline-flex">
              <Boton variante="secundario" icono={<Printer size={14} />} tabIndex={-1}>
                {r.estado === 'EN_CARGUE' ? 'Manifiesto con QR' : 'Planilla'}
              </Boton>
            </a>
          )}
          {r.permisos.volverAPlanear && (
            <Boton variante="secundario" icono={<Undo2 size={14} />} onClick={() => setDialogo('replanear')}>
              Volver a planear
            </Boton>
          )}
          {r.permisos.anular && (
            <Boton variante="secundario" icono={<Ban size={14} />} onClick={() => setDialogo('anular')}>
              Anular
            </Boton>
          )}
          {r.permisos.cargar && (
            <Boton icono={<Truck size={15} />} cargando={enCurso} onClick={() => void cargar()}>
              Confirmar cargue <Kbd className="ml-1">{etiquetaCombo('f9')}</Kbd>
            </Boton>
          )}
        </div>
      </header>

      {error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{error}</Alerta>}
      {r.estado === 'EN_CARGUE' && (
        <Alerta tono="info" icono={<ClipboardList size={15} />}>
          Cargue confirmado. Portería valida el QR de cada entrega al salir el vehículo: {r.validadas} de {r.entregas}.
          {r.validadas > 0 && ' Con entregas afuera la ruta ya no se devuelve ni se anula.'}
        </Alerta>
      )}
      {r.estado === 'EN_RUTA' && (
        <Alerta tono="exito" icono={<CheckCircle2 size={15} />}>
          La ruta salió {r.salioEn ? `el ${formatoFechaHora(r.salioEn)}` : ''}. La mercancía sigue a cargo de la empresa hasta la prueba de entrega.
        </Alerta>
      )}
      {r.anulacion && (
        <Alerta tono="alerta" icono={<Ban size={15} />}>
          Anulada por {r.anulacion.por} el {formatoFechaHora(r.anulacion.en)}: {r.anulacion.motivo}. Sus entregas quedaron libres para otra ruta.
        </Alerta>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card icono={<Route size={20} strokeWidth={1.75} />} titulo="Entregas" descripcion="Por zona y en el orden en que se alistaron.">
          {r.entregasDetalle.length === 0 && <p className="py-6 text-center text-[13px] text-nh-muted">La ruta no lleva entregas.</p>}
          {r.entregasDetalle.length > 0 && (
            <div className="-mx-4 overflow-x-auto">
              <table className="w-full min-w-760px text-left text-[12px] tabular-nums">
                <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                  <tr>
                    <th scope="col" className={th}>Entrega</th>
                    <th scope="col" className={th}>Cliente y obra</th>
                    <th scope="col" className={cn(th, 'text-right')}>Carga</th>
                    <th scope="col" className={th}>Estado</th>
                    {r.permisos.editar && <th scope="col" className={th}><span className="sr-only">Quitar</span></th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-nh-border">
                  {r.entregasDetalle.map((e) => (
                    <tr key={e.salidaId} className="text-nh-text">
                      <td className={td}>
                        <span className="font-mono font-semibold text-nh-strong">{e.numero}</span>
                        <span className="block font-mono text-[11px] text-nh-muted">{e.factura.documento}</span>
                        <span className="block text-[11px] text-nh-muted">{e.zona?.nombre ?? 'Sin zona'}</span>
                      </td>
                      <td className={cn(td, 'max-w-340px')}>
                        <span className="block truncate font-medium text-nh-strong">{e.cliente}</span>
                        {e.direccion ? (
                          <span className="block text-[11px] text-nh-muted">
                            {e.direccion.obra} · {e.direccion.direccion}
                            {e.direccion.ciudad ? `, ${e.direccion.ciudad}` : ''}
                            {e.direccion.contacto || e.direccion.telefono ? ` · ${[e.direccion.contacto, e.direccion.telefono].filter(Boolean).join(' ')}` : ''}
                          </span>
                        ) : (
                          <span className="block text-[11px] text-nh-warning">Sin dirección de entrega</span>
                        )}
                        <span className="block truncate text-[11px] text-nh-muted">{e.productos.map((x) => `${x.sku} × ${Number(x.cantidadBase).toLocaleString('es-CO')}`).join(' · ')}</span>
                      </td>
                      <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>
                        {formatoKg(e.pesoKg)}
                        <span className="block text-[11px] text-nh-muted">{formatoM3(e.volumenM3)}</span>
                        {e.sinMedidas && <span className="block text-[11px] text-nh-warning">sin medidas</span>}
                      </td>
                      <td className={td}>
                        <Badge tono={ESTADOS_ENTREGA[e.estado]?.tono ?? 'neutro'}>{ESTADOS_ENTREGA[e.estado]?.etiqueta ?? e.estado}</Badge>
                        {e.porteria && <span className="mt-1 block text-[11px] text-nh-muted">Portería {formatoFechaHora(e.porteria.en)}</span>}
                      </td>
                      {r.permisos.editar && (
                        <td className={td}>
                          <button
                            type="button"
                            aria-label={`Quitar ${e.numero} de la ruta`}
                            disabled={r.entregasDetalle.length === 1}
                            title={r.entregasDetalle.length === 1 ? 'La ruta debe llevar al menos una entrega: anúlela si no sale' : 'Quitar de la ruta'}
                            onClick={() =>
                              void guardar({ salidaIds: r.entregasDetalle.filter((x) => x.salidaId !== e.salidaId).map((x) => x.salidaId) }).catch((x: unknown) =>
                                setError(erroresDeApi(x).general ?? 'No fue posible quitar la entrega'),
                              )
                            }
                            className="rounded p-1 text-nh-muted hover:bg-white/5 hover:text-nh-danger disabled:opacity-30"
                          >
                            <X size={14} />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card icono={<Truck size={20} strokeWidth={1.75} />} titulo={r.vehiculo.placa} descripcion={`${r.vehiculo.tipo === 'TERCERO' ? 'Tercerizado' : 'Propio'}${r.vehiculo.descripcion ? ` · ${r.vehiculo.descripcion}` : ''}`}>
          <MedidorCarga carga={carga} vehiculo={r.vehiculo} />
          <dl className="mt-4 space-y-2 text-[12px]">
            <div>
              <dt className="text-nh-muted">Conductor</dt>
              <dd className="text-nh-strong">{r.conductor.nombre}</dd>
            </div>
            <div>
              <dt className="text-nh-muted">Planeó</dt>
              <dd className="text-nh-strong">
                {r.creadaPor} <span className="font-mono text-nh-muted">{formatoFechaHora(r.creadoEn)}</span>
              </dd>
            </div>
            {r.cargue && (
              <div>
                <dt className="text-nh-muted">Cargue confirmado</dt>
                <dd className="text-nh-strong">
                  {r.cargue.por} <span className="font-mono text-nh-muted">{formatoFechaHora(r.cargue.en)}</span>
                </dd>
              </div>
            )}
            {r.observaciones && (
              <div>
                <dt className="text-nh-muted">Indicaciones</dt>
                <dd className="text-nh-text">{r.observaciones}</dd>
              </div>
            )}
          </dl>
        </Card>
      </div>

      {dialogo === 'datos' && opciones.datos && <DialogoDatos ruta={r} opciones={opciones.datos} onCerrar={() => setDialogo(null)} onGuardar={async (c) => (await guardar(c), setDialogo(null))} />}
      {dialogo === 'agregar' && <DialogoAgregar ruta={r} onCerrar={() => setDialogo(null)} onGuardar={async (ids) => (await guardar({ salidaIds: [...r.entregasDetalle.map((e) => e.salidaId), ...ids] }), setDialogo(null))} />}
      {dialogo === 'replanear' && (
        <DialogoConfirmacion
          titulo="Volver a planear"
          textoConfirmar="Volver a planear"
          onCancelar={() => setDialogo(null)}
          onConfirmar={async () => {
            await accion('planeacion');
            setDialogo(null);
          }}
        >
          La ruta vuelve a planeada para cambiar vehículo, conductor o entregas. Los QR del manifiesto impreso dejan de servir en portería: reimprímalo al confirmar el cargue otra vez.
        </DialogoConfirmacion>
      )}
      {dialogo === 'anular' && <DialogoAnular numero={r.numero} onCerrar={() => setDialogo(null)} onAnular={async (motivo) => (await accion('anulacion', { motivo }), setDialogo(null))} />}
    </div>
  );
}

function DialogoDatos({ ruta, opciones, onCerrar, onGuardar }: { ruta: TipoRuta; opciones: OpcionesDespacho; onCerrar: () => void; onGuardar: (c: Partial<CambioRuta>) => Promise<unknown> }) {
  const [f, setF] = useState({ fecha: ruta.fecha, vehiculoId: ruta.vehiculo.id, conductorId: ruta.conductor.id, zonaId: ruta.zona?.id ?? '', observaciones: ruta.observaciones ?? '' });
  const [error, setError] = useState<string | null>(null);
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [enCurso, setEnCurso] = useState(false);
  const vehiculo = opciones.vehiculos.find((v) => v.id === f.vehiculoId);
  const guardar = async () => {
    setEnCurso(true);
    setError(null);
    try {
      await onGuardar({ ...f, zonaId: f.zonaId || null, observaciones: f.observaciones });
    } catch (e) {
      const er = erroresDeApi(e);
      setErrores(er.campos);
      setError(er.general);
      setEnCurso(false);
    }
  };
  return (
    <Dialogo
      icono={<Pencil size={18} />}
      titulo={`Datos de ${ruta.numero}`}
      onCerrar={onCerrar}
      bloqueado={enCurso}
      pie={
        <>
          <Boton variante="secundario" onClick={onCerrar} disabled={enCurso}>
            Cancelar
          </Boton>
          <Boton cargando={enCurso} onClick={() => void guardar()}>
            Guardar
          </Boton>
        </>
      }
    >
      <div className="space-y-3">
        {error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{error}</Alerta>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo etiqueta="Fecha de reparto" type="date" min={hoyLocal()} value={f.fecha} error={errores.fecha} onChange={(e) => setF((x) => ({ ...x, fecha: e.target.value }))} />
          <Selector
            etiqueta="Zona de la ruta"
            vacia="Varias zonas"
            opciones={opciones.zonas.filter((z) => z.sucursal.id === ruta.sucursal.id).map((z) => ({ valor: z.id, etiqueta: z.nombre }))}
            value={f.zonaId}
            onChange={(e) => setF((x) => ({ ...x, zonaId: e.target.value }))}
          />
          <Selector
            etiqueta="Vehículo"
            opciones={opciones.vehiculos.map((v) => ({ valor: v.id, etiqueta: `${v.placa} · ${formatoKg(v.capacidadKg)} · ${formatoM3(v.capacidadM3)}${v.enUso ? ` (en ${v.enUso})` : ''}` }))}
            value={f.vehiculoId}
            onChange={(e) => setF((x) => ({ ...x, vehiculoId: e.target.value }))}
          />
          <Selector
            etiqueta="Conductor"
            opciones={opciones.conductores.map((c) => ({ valor: c.id, etiqueta: `${c.nombre}${c.enRuta ? ` (en ${c.enRuta})` : ''}` }))}
            value={f.conductorId}
            onChange={(e) => setF((x) => ({ ...x, conductorId: e.target.value }))}
          />
        </div>
        <MedidorCarga carga={sumar(ruta.entregasDetalle)} vehiculo={vehiculo} />
        <AreaTexto etiqueta="Indicaciones para el conductor" rows={2} maxLength={250} value={f.observaciones} onChange={(e) => setF((x) => ({ ...x, observaciones: e.target.value }))} />
      </div>
    </Dialogo>
  );
}

function DialogoAgregar({ ruta, onCerrar, onGuardar }: { ruta: TipoRuta; onCerrar: () => void; onGuardar: (ids: string[]) => Promise<unknown> }) {
  const pendientes = useRecurso(`/despachos/pendientes?sucursalId=${ruta.sucursal.id}`, PendientesDespacho);
  const [elegidas, setElegidas] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [enCurso, setEnCurso] = useState(false);
  const listas = pendientes.datos?.listas ?? [];
  const carga = sumar([...ruta.entregasDetalle, ...listas.filter((e) => elegidas.includes(e.salidaId))]);
  const agregar = async () => {
    if (!elegidas.length) return;
    setEnCurso(true);
    setError(null);
    try {
      await onGuardar(elegidas);
    } catch (e) {
      setError(erroresDeApi(e).general ?? 'No fue posible agregar las entregas');
      setEnCurso(false);
    }
  };
  return (
    <Dialogo
      icono={<PackagePlus size={18} />}
      titulo={`Agregar entregas a ${ruta.numero}`}
      onCerrar={onCerrar}
      bloqueado={enCurso}
      className="sm:max-w-2xl"
      pie={
        <>
          <Boton variante="secundario" onClick={onCerrar} disabled={enCurso}>
            Cancelar
          </Boton>
          <Boton cargando={enCurso} disabled={!elegidas.length} onClick={() => void agregar()}>
            Agregar {elegidas.length || ''}
          </Boton>
        </>
      }
    >
      <div className="space-y-3">
        {error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{error}</Alerta>}
        <MedidorCarga carga={carga} vehiculo={ruta.vehiculo} />
        {pendientes.datos && listas.length === 0 && <p className="py-4 text-center text-[13px] text-nh-muted">No hay más domicilios alistados en la sede.</p>}
        <ul className="max-h-[50vh] divide-y divide-nh-border overflow-y-auto rounded-md border border-nh-border">
          {listas.map((e) => (
            <li key={e.salidaId}>
              <label className="flex cursor-pointer items-start gap-3 px-3 py-2 text-[12px] hover:bg-white/0.03">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 accent-nh-primary-bright"
                  checked={elegidas.includes(e.salidaId)}
                  onChange={() => setElegidas((x) => (x.includes(e.salidaId) ? x.filter((y) => y !== e.salidaId) : [...x, e.salidaId]))}
                />
                <span className="min-w-0 flex-1">
                  <span className="font-mono font-semibold text-nh-strong">{e.numero}</span> · {e.cliente}
                  <span className="block truncate text-[11px] text-nh-muted">
                    {e.zona?.nombre ?? 'Sin zona'} · {e.direccion?.obra ?? 'Sin dirección'}
                  </span>
                </span>
                <span className="whitespace-nowrap text-right font-mono tabular-nums">
                  {formatoKg(e.pesoKg)}
                  <span className="block text-[11px] text-nh-muted">{formatoM3(e.volumenM3)}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      </div>
    </Dialogo>
  );
}

function DialogoAnular({ numero, onCerrar, onAnular }: { numero: string; onCerrar: () => void; onAnular: (motivo: string) => Promise<unknown> }) {
  const [motivo, setMotivo] = useState('');
  const [enCurso, setEnCurso] = useState(false);
  const valido = motivo.trim().length >= 5;
  return (
    <Dialogo
      icono={<Ban size={18} />}
      titulo={`Anular ${numero}`}
      descripcion="Las entregas quedan libres para otra ruta. La anulación no se puede deshacer."
      onCerrar={onCerrar}
      bloqueado={enCurso}
      pie={
        <>
          <Boton variante="secundario" onClick={onCerrar} disabled={enCurso}>
            Cancelar
          </Boton>
          <Boton
            variante="peligro"
            cargando={enCurso}
            disabled={!valido}
            onClick={async () => {
              setEnCurso(true);
              await onAnular(motivo.trim());
              setEnCurso(false);
            }}
          >
            Anular ruta
          </Boton>
        </>
      }
    >
      <AreaTexto etiqueta="Motivo" data-autofocus rows={3} maxLength={250} value={motivo} placeholder="Ej.: el cliente pidió entregar mañana" onChange={(e) => setMotivo(e.target.value)} />
    </Dialogo>
  );
}