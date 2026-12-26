'use client';

import { useState } from 'react';
import { AlertTriangle, IdCard, Pencil, Plus, UserCheck } from 'lucide-react';
import { type ClienteDetalle, EdicionAutorizado, NuevoAutorizado, type PersonaAutorizada } from '@nohemi/contracts';
import { Alerta, Badge, Boton, Campo, Card, Casilla, Dialogo, IconButton, cn } from '@nohemi/ui';
import { api } from '@/lib/api';
import { enlaceTelefono } from '@/lib/clientes';
import { erroresDeApi, erroresPorCampo } from '@/lib/formularios';

interface Valores {
  nombre: string;
  numeroIdentificacion: string;
  cargo: string;
  telefono: string;
  estado: 'ACTIVO' | 'INACTIVO';
}

const valoresDe = (p: PersonaAutorizada | null): Valores => ({
  nombre: p?.nombre ?? '',
  numeroIdentificacion: p?.numeroIdentificacion ?? '',
  cargo: p?.cargo ?? '',
  telefono: p?.telefono ?? '',
  estado: p?.estado ?? 'ACTIVO',
});

/**
 * RF-12 / RF-15 · Personas autorizadas por el cliente para retirar material: en cada vale de
 * retiro parcial se valida su documento y se registra su firma.
 */
export function AutorizadosCliente({ cliente, onCambio }: { cliente: ClienteDetalle; onCambio: () => void }) {
  const editable = cliente.permisos.editarFicha;
  const [verInactivas, setVerInactivas] = useState(false);
  const [form, setForm] = useState<{ persona: PersonaAutorizada | null; v: Valores } | null>(null);
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const inactivas = cliente.autorizados.filter((p) => p.estado === 'INACTIVO').length;
  const visibles = cliente.autorizados.filter((p) => verInactivas || p.estado === 'ACTIVO');

  const abrir = (persona: PersonaAutorizada | null) => {
    setErrores({});
    setGeneral(null);
    setForm({ persona, v: valoresDe(persona) });
  };
  const cambiar = <K extends keyof Valores>(k: K, valor: Valores[K]) => setForm((f) => (f ? { ...f, v: { ...f.v, [k]: valor } } : f));

  const guardar = async () => {
    if (!form || enviando) return;
    const { estado, ...resto } = form.v;
    const datos = form.persona ? EdicionAutorizado.safeParse({ ...resto, estado }) : NuevoAutorizado.safeParse(resto);
    if (!datos.success) {
      setErrores(erroresPorCampo(datos.error.issues));
      return;
    }
    setErrores({});
    setGeneral(null);
    setEnviando(true);
    try {
      if (form.persona) await api(`/ventas/clientes/${cliente.id}/autorizados/${form.persona.id}`, { metodo: 'PUT', cuerpo: datos.data });
      else await api(`/ventas/clientes/${cliente.id}/autorizados`, { metodo: 'POST', cuerpo: datos.data });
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
      icono={<UserCheck size={20} strokeWidth={1.75} />}
      titulo="Personas autorizadas para retirar"
      descripcion="Se valida su documento al entregar material en custodia o en patio."
      extra={
        editable && (
          <Boton variante="secundario" icono={<Plus size={14} />} onClick={() => abrir(null)}>
            Autorizar persona
          </Boton>
        )
      }
    >
      {visibles.length === 0 ? (
        <p className="py-6 text-center text-[13px] text-nh-muted">{inactivas > 0 ? 'No hay personas autorizadas vigentes.' : 'Nadie autorizado: solo el titular retira material.'}</p>
      ) : (
        <ul className="-mx-4 divide-y divide-nh-border border-y border-nh-border">
          {visibles.map((p) => (
            <li key={p.id} className={cn('flex items-center gap-3 px-4 py-2 text-[12px]', p.estado === 'INACTIVO' && 'opacity-60')}>
              <IdCard size={15} className="shrink-0 text-nh-muted" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-nh-strong">{p.nombre}</span>
                  {p.cargo && <span className="text-nh-muted">{p.cargo}</span>}
                  {p.estado === 'INACTIVO' && <Badge tono="neutro">Revocada</Badge>}
                </p>
                <p className="font-mono text-[11px] text-nh-muted">
                  Doc. {p.numeroIdentificacion}
                  {p.telefono && (
                    <>
                      {' · '}
                      <a href={enlaceTelefono(p.telefono)} className="hover:underline">
                        {p.telefono}
                      </a>
                    </>
                  )}
                </p>
              </div>
              {editable && (
                <IconButton etiqueta={`Editar ${p.nombre}`} onClick={() => abrir(p)} className="size-7 text-nh-muted hover:bg-white/5 hover:text-nh-strong">
                  <Pencil size={13} />
                </IconButton>
              )}
            </li>
          ))}
        </ul>
      )}
      {inactivas > 0 && (
        <button type="button" onClick={() => setVerInactivas((x) => !x)} className="mt-2 text-[12px] text-nh-primary-bright hover:underline">
          {verInactivas ? 'Ocultar revocadas' : `Mostrar ${inactivas} revocada${inactivas === 1 ? '' : 's'}`}
        </button>
      )}

      {form && (
        <Dialogo
          titulo={form.persona ? `Editar autorización de ${form.persona.nombre}` : 'Autorizar persona para retirar material'}
          descripcion="Si la persona estuvo autorizada antes, se reactiva con estos datos."
          onCerrar={() => setForm(null)}
          bloqueado={enviando}
          pie={
            <>
              <Boton variante="secundario" onClick={() => setForm(null)} disabled={enviando}>
                Cancelar
              </Boton>
              <Boton onClick={() => void guardar()} cargando={enviando}>
                {form.persona ? 'Guardar' : 'Autorizar'}
              </Boton>
            </>
          }
        >
          <div className="space-y-3">
            {general && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{general}</Alerta>}
            <div className="grid gap-3 sm:grid-cols-2">
              <Campo etiqueta="Nombre completo" data-autofocus value={form.v.nombre} error={errores.nombre} onChange={(e) => cambiar('nombre', e.target.value)} className="sm:col-span-2" />
              <Campo
                etiqueta="Documento de identidad"
                value={form.v.numeroIdentificacion}
                error={errores.numeroIdentificacion}
                autoComplete="off"
                onChange={(e) => cambiar('numeroIdentificacion', e.target.value)}
                className="[&_input]:font-mono"
              />
              <Campo etiqueta="Teléfono" value={form.v.telefono} error={errores.telefono} onChange={(e) => cambiar('telefono', e.target.value)} />
              <Campo etiqueta="Cargo o relación" placeholder="Maestro de obra, residente, conductor…" value={form.v.cargo} error={errores.cargo} onChange={(e) => cambiar('cargo', e.target.value)} className="sm:col-span-2" />
              {form.persona && (
                <Casilla
                  etiqueta="Autorización vigente (desmarque para revocarla)"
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