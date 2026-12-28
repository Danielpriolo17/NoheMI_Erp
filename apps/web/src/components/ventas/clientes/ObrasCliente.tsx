'use client';

import { useState } from 'react';
import { AlertTriangle, HardHat, MapPin, Pencil, Phone, Plus } from 'lucide-react';
import { type ClienteDetalle, EdicionObra, NuevaObra, type ObraCliente, OpcionesClientes } from '@nohemi/contracts';
import { Alerta, AreaTexto, Badge, Boton, Campo, Card, Casilla, Dialogo, IconButton, Selector, cn } from '@nohemi/ui';
import { useRecurso } from '@/hooks/useRecurso';
import { api } from '@/lib/api';
import { enlaceMapa, enlaceTelefono } from '@/lib/clientes';
import { erroresDeApi, erroresPorCampo } from '@/lib/formularios';

interface Valores {
  nombreObra: string;
  direccion: string;
  ciudad: string;
  zonaId: string;
  contacto: string;
  telefono: string;
  indicaciones: string;
  latitud: string;
  longitud: string;
  estado: 'ACTIVO' | 'INACTIVO';
}

const valoresDe = (o: ObraCliente | null, ciudad: string | null): Valores => ({
  nombreObra: o?.nombreObra ?? '',
  direccion: o?.direccion ?? '',
  ciudad: o?.ciudad ?? ciudad ?? '',
  zonaId: o?.zona?.id ?? '',
  contacto: o?.contacto ?? '',
  telefono: o?.telefono ?? '',
  indicaciones: o?.indicaciones ?? '',
  latitud: o?.latitud ?? '',
  longitud: o?.longitud ?? '',
  estado: o?.estado ?? 'ACTIVO',
});

/** RF-12 / RF-16 · Obras y direcciones de entrega del cliente: destino de despachos y cotizaciones. */
export function ObrasCliente({ cliente, onCambio }: { cliente: ClienteDetalle; onCambio: () => void }) {
  const editable = cliente.permisos.editarFicha;
  const [verInactivas, setVerInactivas] = useState(false);
  const [form, setForm] = useState<{ obra: ObraCliente | null; v: Valores } | null>(null);
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const opciones = useRecurso(form ? '/ventas/clientes/opciones' : null, OpcionesClientes);
  const inactivas = cliente.obras.filter((o) => o.estado === 'INACTIVO').length;
  const visibles = cliente.obras.filter((o) => verInactivas || o.estado === 'ACTIVO');

  const abrir = (obra: ObraCliente | null) => {
    setErrores({});
    setGeneral(null);
    setForm({ obra, v: valoresDe(obra, cliente.ciudad) });
  };
  const cambiar = <K extends keyof Valores>(k: K, valor: Valores[K]) => setForm((f) => (f ? { ...f, v: { ...f.v, [k]: valor } } : f));

  const guardar = async () => {
    if (!form || enviando) return;
    const { estado, zonaId, ...resto } = form.v;
    const cuerpo = { ...resto, zonaId: zonaId || null };
    const datos = form.obra ? EdicionObra.safeParse({ ...cuerpo, estado }) : NuevaObra.safeParse(cuerpo);
    if (!datos.success) {
      setErrores(erroresPorCampo(datos.error.issues));
      return;
    }
    setErrores({});
    setGeneral(null);
    setEnviando(true);
    try {
      if (form.obra) await api(`/ventas/clientes/${cliente.id}/obras/${form.obra.id}`, { metodo: 'PUT', cuerpo: datos.data });
      else await api(`/ventas/clientes/${cliente.id}/obras`, { metodo: 'POST', cuerpo: datos.data });
      setForm(null);
      onCambio();
    } catch (e) {
      const r = erroresDeApi(e);
      setErrores(r.campos);
      setGeneral(r.general);
    }
    setEnviando(false);
  };

  return (
    <Card
      icono={<HardHat size={20} strokeWidth={1.75} />}
      titulo="Obras y direcciones de entrega"
      descripcion="Destino de los despachos. El contacto en obra recibe el material."
      extra={
        editable && (
          <Boton variante="secundario" icono={<Plus size={14} />} onClick={() => abrir(null)}>
            Agregar obra
          </Boton>
        )
      }
    >
      {visibles.length === 0 ? (
        <p className="py-6 text-center text-[13px] text-nh-muted">{inactivas > 0 ? 'No hay obras activas.' : 'Sin obras registradas: los despachos irán a la dirección principal.'}</p>
      ) : (
        <ul className="-mx-4 divide-y divide-nh-border border-y border-nh-border">
          {visibles.map((o) => (
            <li key={o.id} className={cn('flex items-start gap-3 px-4 py-2.5 text-[12px]', o.estado === 'INACTIVO' && 'opacity-60')}>
              <MapPin size={15} className="mt-0.5 shrink-0 text-nh-muted" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-nh-strong">{o.nombreObra}</span>
                  {o.zona && <Badge tono="primario">Zona {o.zona.nombre}</Badge>}
                  {o.estado === 'INACTIVO' && <Badge tono="neutro">Inactiva</Badge>}
                </p>
                <p className="text-nh-text">
                  {o.direccion}
                  {o.ciudad ? ` · ${o.ciudad}` : ''}
                  {o.latitud && o.longitud && (
                    <>
                      {' · '}
                      <a href={enlaceMapa(o.latitud, o.longitud)} target="_blank" rel="noreferrer" className="text-nh-primary-bright hover:underline">
                        ver mapa
                      </a>
                    </>
                  )}
                </p>
                {(o.contacto || o.telefono) && (
                  <p className="flex items-center gap-1 text-nh-muted">
                    <Phone size={11} aria-hidden /> {o.contacto ?? 'Contacto'}
                    {o.telefono && (
                      <a href={enlaceTelefono(o.telefono)} className="font-mono hover:underline">
                        {o.telefono}
                      </a>
                    )}
                  </p>
                )}
                {o.indicaciones && <p className="text-[11px] italic text-nh-muted">{o.indicaciones}</p>}
              </div>
              {editable && (
                <IconButton etiqueta={`Editar ${o.nombreObra}`} onClick={() => abrir(o)} className="size-7 text-nh-muted hover:bg-white/5 hover:text-nh-strong">
                  <Pencil size={13} />
                </IconButton>
              )}
            </li>
          ))}
        </ul>
      )}
      {inactivas > 0 && (
        <button type="button" onClick={() => setVerInactivas((x) => !x)} className="mt-2 text-[12px] text-nh-primary-bright hover:underline">
          {verInactivas ? 'Ocultar inactivas' : `Mostrar ${inactivas} inactiva${inactivas === 1 ? '' : 's'}`}
        </button>
      )}

      {form && (
        <Dialogo
          titulo={form.obra ? `Editar obra ${form.obra.nombreObra}` : 'Nueva obra o dirección de entrega'}
          onCerrar={() => setForm(null)}
          bloqueado={enviando}
          className="sm:max-w-2xl"
          pie={
            <>
              <Boton variante="secundario" onClick={() => setForm(null)} disabled={enviando}>
                Cancelar
              </Boton>
              <Boton onClick={() => void guardar()} cargando={enviando}>
                {form.obra ? 'Guardar' : 'Agregar obra'}
              </Boton>
            </>
          }
        >
          <div className="space-y-3">
            {general && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{general}</Alerta>}
            <div className="grid gap-3 sm:grid-cols-2">
              <Campo etiqueta="Nombre de la obra" data-autofocus value={form.v.nombreObra} error={errores.nombreObra} onChange={(e) => cambiar('nombreObra', e.target.value)} className="sm:col-span-2" />
              <Campo etiqueta="Dirección" value={form.v.direccion} error={errores.direccion} onChange={(e) => cambiar('direccion', e.target.value)} className="sm:col-span-2" />
              <Campo etiqueta="Ciudad" value={form.v.ciudad} error={errores.ciudad} onChange={(e) => cambiar('ciudad', e.target.value)} />
              <Selector
                etiqueta="Zona de despacho"
                vacia={opciones.datos?.zonas.length ? 'Sin zona' : 'Aún no hay zonas'}
                opciones={(opciones.datos?.zonas ?? []).map((z) => ({ valor: z.id, etiqueta: `${z.nombre} · ${z.sucursal}` }))}
                value={form.v.zonaId}
                error={errores.zonaId}
                onChange={(e) => cambiar('zonaId', e.target.value)}
              />
              <Campo etiqueta="Contacto en la obra" value={form.v.contacto} error={errores.contacto} onChange={(e) => cambiar('contacto', e.target.value)} />
              <Campo etiqueta="Teléfono del contacto" value={form.v.telefono} error={errores.telefono} onChange={(e) => cambiar('telefono', e.target.value)} />
              <AreaTexto
                etiqueta="Indicaciones para el conductor"
                rows={2}
                value={form.v.indicaciones}
                error={errores.indicaciones}
                onChange={(e) => cambiar('indicaciones', e.target.value)}
                className="sm:col-span-2"
              />
              <Campo etiqueta="Latitud (opcional)" inputMode="decimal" value={form.v.latitud} error={errores.latitud} placeholder="6.2088" onChange={(e) => cambiar('latitud', e.target.value)} className="[&_input]:font-mono" />
              <Campo etiqueta="Longitud (opcional)" inputMode="decimal" value={form.v.longitud} error={errores.longitud} placeholder="-75.5679" onChange={(e) => cambiar('longitud', e.target.value)} className="[&_input]:font-mono" />
              {form.obra && (
                <Casilla
                  etiqueta="Obra activa (se puede elegir en cotizaciones y despachos)"
                  checked={form.v.estado === 'ACTIVO'}
                  onChange={(e) => cambiar('estado', e.target.checked ? 'ACTIVO' : 'INACTIVO')}
                  className="sm:col-span-2"
                />
              )}
            </div>
          </div>
        </Dialogo>
      )}
    </Card>
  );
}