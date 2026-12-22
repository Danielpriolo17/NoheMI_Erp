'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Pencil, Plus, Star, Tags } from 'lucide-react';
import {
  EdicionListaPrecio, IdCreado, type ListaPrecioResumen, ListasPrecios, NOMBRES_SEGMENTO, NuevaListaPrecio, SegmentoCliente,
} from '@nohemi/contracts';
import { Alerta, AreaTexto, Badge, Boton, Campo, Card, Casilla, Dialogo, IconButton, Selector, cn } from '@nohemi/ui';
import { DialogoConfirmacion } from '@/components/comun/DialogoConfirmacion';
import { Migas } from '@/components/comun/Migas';
import { useRecurso } from '@/hooks/useRecurso';
import { api } from '@/lib/api';
import { formatoEntero } from '@/lib/formato';
import { erroresDeApi, erroresPorCampo } from '@/lib/formularios';
import { formatoFechaHora } from '@/lib/inventario';
import { TONO_SEGMENTO } from '@/lib/precios';
import { useSesion } from '@/lib/sesion/SesionProvider';

const th = 'px-2 py-2 text-left font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-middle first:pl-4 last:pr-4';
const SEGMENTOS = SegmentoCliente.options.map((s) => ({ valor: s, etiqueta: NOMBRES_SEGMENTO[s] }));

type Formulario = { id: string | null; codigo: string; nombre: string; segmento: SegmentoCliente; descripcion: string; activa: boolean };
const vacio: Formulario = { id: null, codigo: '', nombre: '', segmento: 'MAYORISTA', descripcion: '', activa: true };

/** RF-12 · Listas de precios por segmento: la predeterminada atiende al público y respalda a las demás. */
export function PanelListas() {
  const router = useRouter();
  const { tienePermiso } = useSesion();
  const [todas, setTodas] = useState(false);
  const listas = useRecurso(`/ventas/listas?todas=${todas ? 1 : 0}`, ListasPrecios);
  const [form, setForm] = useState<Formulario | null>(null);
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [predeterminar, setPredeterminar] = useState<ListaPrecioResumen | null>(null);

  const abrir = (l?: ListaPrecioResumen) => {
    setErrores({});
    setGeneral(null);
    setForm(l ? { id: l.id, codigo: l.codigo, nombre: l.nombre, segmento: l.segmento, descripcion: l.descripcion ?? '', activa: l.estado === 'ACTIVO' } : vacio);
  };
  const guardar = async () => {
    if (!form) return;
    const datos = { nombre: form.nombre, segmento: form.segmento, descripcion: form.descripcion.trim() || null };
    const v = form.id ? EdicionListaPrecio.safeParse({ ...datos, estado: form.activa ? 'ACTIVO' : 'INACTIVO' }) : NuevaListaPrecio.safeParse({ ...datos, codigo: form.codigo });
    if (!v.success) {
      setErrores(erroresPorCampo(v.error.issues));
      return;
    }
    setEnviando(true);
    try {
      if (form.id) {
        await api(`/ventas/listas/${form.id}`, { metodo: 'PUT', cuerpo: v.data });
        setForm(null);
        await listas.recargar();
      } else {
        const r = await api('/ventas/listas', { metodo: 'POST', cuerpo: v.data, esquema: IdCreado });
        router.push(`/ventas/listas/${r.id}`);
      }
    } catch (e) {
      const r = erroresDeApi(e);
      setErrores(r.campos);
      setGeneral(r.general);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Ventas y POS', href: '/ventas' }, { titulo: 'Listas de precios' }]} />
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-64 flex-1">
          <h1 className="text-xl font-semibold text-nh-strong">Listas de precios</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">
            Cada cliente compra con la lista de su segmento. Lo que una lista no tenga se cobra con la predeterminada. Ningún precio puede quedar por debajo del margen mínimo de su categoría.
          </p>
        </div>
        <Casilla etiqueta="Ver inactivas" checked={todas} onChange={(e) => setTodas(e.target.checked)} />
        {tienePermiso('costos:crear') && (
          <Boton icono={<Plus size={15} />} onClick={() => abrir()}>
            Nueva lista
          </Boton>
        )}
      </header>

      {listas.error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{listas.error}</Alerta>}

      <Card icono={<Tags size={20} strokeWidth={1.75} />} titulo="Listas">
        <div className="-mx-4 overflow-x-auto">
          <table className="w-full min-w-760px text-[12px] tabular-nums">
            <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
              <tr>
                <th scope="col" className={th}>Lista</th>
                <th scope="col" className={th}>Segmento</th>
                <th scope="col" className={cn(th, 'text-right')}>Precios</th>
                <th scope="col" className={cn(th, 'text-right')}>Descuentos por volumen</th>
                <th scope="col" className={th}>Actualizada</th>
                <th scope="col" className={cn(th, 'w-24')}>
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-nh-border">
              {(listas.datos ?? []).map((l) => (
                <tr key={l.id} className={cn('text-nh-text', l.estado === 'INACTIVO' && 'opacity-60')}>
                  <td className={td}>
                    <Link href={`/ventas/listas/${l.id}`} className="font-semibold text-nh-strong hover:underline">
                      {l.nombre}
                    </Link>
                    <span className="ml-2 font-mono text-[11px] text-nh-muted">{l.codigo}</span>
                    {l.predeterminada && (
                      <Badge tono="primario" className="ml-2">
                        Predeterminada
                      </Badge>
                    )}
                    {l.estado === 'INACTIVO' && (
                      <Badge tono="neutro" className="ml-2">
                        Inactiva
                      </Badge>
                    )}
                    {l.descripcion && <p className="text-[11px] text-nh-muted">{l.descripcion}</p>}
                  </td>
                  <td className={td}>
                    <Badge tono={TONO_SEGMENTO[l.segmento]}>{NOMBRES_SEGMENTO[l.segmento]}</Badge>
                  </td>
                  <td className={cn(td, 'text-right font-mono')}>{formatoEntero(l.precios)}</td>
                  <td className={cn(td, 'text-right font-mono')}>{formatoEntero(l.escalas)}</td>
                  <td className={cn(td, 'whitespace-nowrap font-mono')}>{formatoFechaHora(l.actualizadoEn)}</td>
                  <td className={cn(td, 'whitespace-nowrap text-right')}>
                    {tienePermiso('costos:editar') && !l.predeterminada && l.estado === 'ACTIVO' && (
                      <IconButton etiqueta={`Hacer predeterminada ${l.nombre}`} onClick={() => setPredeterminar(l)} className="text-nh-muted hover:bg-white/5 hover:text-nh-strong">
                        <Star size={15} />
                      </IconButton>
                    )}
                    {tienePermiso('costos:editar') && (
                      <IconButton etiqueta={`Editar ${l.nombre}`} onClick={() => abrir(l)} className="text-nh-muted hover:bg-white/5 hover:text-nh-strong">
                        <Pencil size={15} />
                      </IconButton>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {form && (
        <Dialogo
          titulo={form.id ? `Editar lista ${form.codigo}` : 'Nueva lista de precios'}
          onCerrar={() => setForm(null)}
          bloqueado={enviando}
          pie={
            <>
              <Boton variante="secundario" onClick={() => setForm(null)} disabled={enviando}>
                Cancelar
              </Boton>
              <Boton onClick={() => void guardar()} disabled={enviando}>
                {form.id ? 'Guardar' : 'Crear y poner precios'}
              </Boton>
            </>
          }
        >
          <div className="space-y-3">
            {general && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{general}</Alerta>}
            {!form.id && (
              <Campo
                etiqueta="Código"
                data-autofocus
                value={form.codigo}
                error={errores.codigo}
                maxLength={20}
                placeholder="MAYORISTA"
                onChange={(e) => setForm({ ...form, codigo: e.target.value.toUpperCase() })}
                ayuda="No cambia después de creada."
              />
            )}
            <Campo etiqueta="Nombre" value={form.nombre} error={errores.nombre} maxLength={80} onChange={(e) => setForm({ ...form, nombre: e.target.value })} />
            <Selector etiqueta="Segmento" value={form.segmento} opciones={SEGMENTOS} onChange={(e) => setForm({ ...form, segmento: e.target.value as SegmentoCliente })} />
            <AreaTexto etiqueta="Descripción" rows={2} maxLength={200} value={form.descripcion} error={errores.descripcion} onChange={(e) => setForm({ ...form, descripcion: e.target.value })} />
            {form.id && <Casilla etiqueta="Activa" descripcion="Una lista inactiva no se puede asignar ni usar para vender." checked={form.activa} onChange={(e) => setForm({ ...form, activa: e.target.checked })} />}
          </div>
        </Dialogo>
      )}
      {predeterminar && (
        <DialogoConfirmacion
          titulo={`Hacer predeterminada «${predeterminar.nombre}»`}
          textoConfirmar="Hacer predeterminada"
          onConfirmar={async () => {
            try {
              await api(`/ventas/listas/${predeterminar.id}/predeterminada`, { metodo: 'POST' });
            } catch (e) {
              throw new Error(erroresDeApi(e).general ?? 'No fue posible cambiar la lista predeterminada');
            }
            setPredeterminar(null);
            await listas.recargar();
          }}
          onCancelar={() => setPredeterminar(null)}
        >
          <p>Será la lista del público de mostrador y la de respaldo para los productos que otras listas no tengan.</p>
        </DialogoConfirmacion>
      )}
    </div>
  );
}