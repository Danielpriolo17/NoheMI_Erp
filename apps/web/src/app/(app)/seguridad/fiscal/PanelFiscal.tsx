'use client';

import { useState } from 'react';
import { AlertTriangle, FileBadge, ListOrdered, Plus, RefreshCw } from 'lucide-react';
import {
  type Consecutivo, ListaAlertasFiscales, ListaConsecutivos, ListaResoluciones, ListaSucursales, ListaTerminales, type Resolucion, TIPOS_DOCUMENTO,
} from '@nohemi/contracts';
import { Alerta, Badge, Boton, Card, Casilla, IconButton, cn } from '@nohemi/ui';
import { DialogoConfirmacion } from '@/components/comun/DialogoConfirmacion';
import { Migas } from '@/components/comun/Migas';
import { BarraUso } from '@/components/fiscal/BarraUso';
import { FormConsecutivo } from '@/components/fiscal/FormConsecutivo';
import { FormResolucion } from '@/components/fiscal/FormResolucion';
import { ListaAlertas } from '@/components/fiscal/ListaAlertas';
import { useRecurso } from '@/hooks/useRecurso';
import { notificarCambioAlertas } from '@/lib/alertas/eventos';
import { api } from '@/lib/api';
import { fechaCorta, formatoEntero } from '@/lib/formato';
import { useSesion } from '@/lib/sesion/SesionProvider';

type Accion =
  | { readonly tipo: 'resolucion' }
  | { readonly tipo: 'consecutivo' }
  | { readonly tipo: 'estado'; readonly recurso: 'resoluciones' | 'consecutivos'; readonly id: string; readonly nombre: string; readonly activar: boolean };

const th = 'px-2 py-2 font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 first:pl-4 last:pr-4';

function textoVigencia(r: Resolucion) {
  if (r.diasRestantes < 0) return <span className="text-nh-danger">Vencida</span>;
  if (r.diasRestantes <= 15) return <span className="text-nh-warning">{r.diasRestantes === 0 ? 'Vence hoy' : `${r.diasRestantes} días`}</span>;
  return <span className="text-nh-muted">{formatoEntero(r.diasRestantes)} días</span>;
}

const alcance = (c: Consecutivo) =>
  c.terminal ? <span className="font-mono">{c.terminal.codigo}</span> : c.sucursal ? `Sucursal ${c.sucursal.nombre}` : 'Todas';

/** RF-03 · Resoluciones DIAN, consecutivos y alertas preventivas. */
export function PanelFiscal() {
  const { tienePermiso } = useSesion();
  const puedeCrear = tienePermiso('fiscal:crear');
  const puedeEditar = tienePermiso('fiscal:editar');
  const resoluciones = useRecurso('/fiscal/resoluciones', ListaResoluciones);
  const consecutivos = useRecurso('/fiscal/consecutivos', ListaConsecutivos);
  const alertas = useRecurso('/fiscal/alertas', ListaAlertasFiscales);
  const sucursales = useRecurso(puedeCrear ? '/sucursales' : null, ListaSucursales);
  const terminales = useRecurso(puedeCrear ? '/terminales' : null, ListaTerminales);
  const [accion, setAccion] = useState<Accion | null>(null);
  const [verInactivos, setVerInactivos] = useState(false);
  const visibles = <T extends { estado: string }>(l: readonly T[] | undefined): T[] => (l ?? []).filter((x) => verInactivos || x.estado === 'ACTIVO');
  const listaResoluciones = visibles(resoluciones.datos?.elementos);
  const listaConsecutivos = visibles(consecutivos.datos?.elementos);

  const recargar = async () => {
    await Promise.all([resoluciones.recargar(), consecutivos.recargar(), alertas.recargar(), terminales.recargar()]);
    notificarCambioAlertas();
  };
  const terminar = () => {
    setAccion(null);
    void recargar();
  };
  const error = resoluciones.error ?? consecutivos.error ?? alertas.error;
  const cargando = resoluciones.cargando || consecutivos.cargando;

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Seguridad y Parámetros', href: '/seguridad' }, { titulo: 'Consecutivos fiscales' }]} />
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold text-nh-strong">Consecutivos fiscales</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">Resoluciones DIAN y numeración estricta sin saltos de cada documento (RF-03).</p>
        </div>
        <Casilla etiqueta="Mostrar inactivos" checked={verInactivos} onChange={(e) => setVerInactivos(e.target.checked)} className="mb-1.5" />
        <IconButton etiqueta="Actualizar" onClick={() => void recargar()} disabled={cargando} className="text-nh-text hover:bg-white/5">
          <RefreshCw size={16} className={cargando ? 'animate-spin' : undefined} />
        </IconButton>
      </header>

      {error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{error}</Alerta>}
      <ListaAlertas alertas={alertas.datos?.elementos ?? []} />

      <Card
        icono={<FileBadge size={20} strokeWidth={1.75} />}
        titulo="Resoluciones DIAN"
        descripcion="Rangos autorizados para factura electrónica, documento equivalente POS y contingencia."
        extra={
          puedeCrear && (
            <Boton variante="secundario" icono={<Plus size={15} />} onClick={() => setAccion({ tipo: 'resolucion' })}>
              Nueva resolución
            </Boton>
          )
        }
      >
        {resoluciones.datos && listaResoluciones.length === 0 && (
          <p className="py-6 text-center text-[13px] text-nh-muted">No hay resoluciones {verInactivos ? 'registradas' : 'activas'}.</p>
        )}
        {listaResoluciones.length > 0 && (
          <div className="-mx-4 overflow-x-auto">
            <table className="w-full min-w-920px text-left text-[12px] tabular-nums">
              <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                <tr>
                  <th scope="col" className={th}>Documento</th>
                  <th scope="col" className={th}>Resolución</th>
                  <th scope="col" className={th}>Prefijo y rango</th>
                  <th scope="col" className={th}>Vigencia</th>
                  <th scope="col" className={th}>Restan</th>
                  <th scope="col" className={th}>Uso</th>
                  <th scope="col" className={th}>Estado</th>
                  {puedeEditar && <th scope="col" className={th}><span className="sr-only">Acciones</span></th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-nh-border">
                {listaResoluciones.map((r) => (
                  <tr key={r.id} className={cn('text-nh-text', r.estado === 'INACTIVO' && 'opacity-50')}>
                    <td className={cn(td, 'font-medium text-nh-strong')}>{TIPOS_DOCUMENTO[r.tipoDocumento].titulo}</td>
                    <td className={cn(td, 'font-mono')}>{r.numeroResolucion}</td>
                    <td className={cn(td, 'whitespace-nowrap font-mono')}>
                      {r.prefijo} {formatoEntero(r.numeroDesde)}–{formatoEntero(r.numeroHasta)}
                    </td>
                    <td className={cn(td, 'whitespace-nowrap font-mono')}>
                      {fechaCorta(r.vigenteDesde)} → {fechaCorta(r.vigenteHasta)}
                    </td>
                    <td className={cn(td, 'whitespace-nowrap')}>{textoVigencia(r)}</td>
                    <td className={td}>
                      <BarraUso porcentaje={r.porcentajeUso} />
                    </td>
                    <td className={td}>
                      <Badge tono={r.estado === 'ACTIVO' ? 'exito' : 'neutro'}>{r.estado === 'ACTIVO' ? 'Activa' : 'Inactiva'}</Badge>
                    </td>
                    {puedeEditar && (
                      <td className={cn(td, 'text-right')}>
                        <Boton
                          variante="fantasma"
                          className="h-7 px-2 text-[12px]"
                          onClick={() =>
                            setAccion({ tipo: 'estado', recurso: 'resoluciones', id: r.id, nombre: `la resolución ${r.numeroResolucion}`, activar: r.estado !== 'ACTIVO' })
                          }
                        >
                          {r.estado === 'ACTIVO' ? 'Inactivar' : 'Activar'}
                        </Boton>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card
        icono={<ListOrdered size={20} strokeWidth={1.75} />}
        titulo="Consecutivos"
        descripcion="Numeración de cada documento por terminal, sucursal o global. Una caja usa la de su terminal; si no tiene, la de su sucursal y luego la global."
        extra={
          puedeCrear && (
            <Boton variante="secundario" icono={<Plus size={15} />} onClick={() => setAccion({ tipo: 'consecutivo' })}>
              Nuevo consecutivo
            </Boton>
          )
        }
      >
        {consecutivos.datos && listaConsecutivos.length === 0 && (
          <p className="py-6 text-center text-[13px] text-nh-muted">No hay consecutivos activos. Cree al menos los de venta y contingencia de cada caja.</p>
        )}
        {listaConsecutivos.length > 0 && (
          <div className="-mx-4 overflow-x-auto">
            <table className="w-full min-w-920px text-left text-[12px] tabular-nums">
              <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                <tr>
                  <th scope="col" className={th}>Documento</th>
                  <th scope="col" className={th}>Alcance</th>
                  <th scope="col" className={th}>Prefijo y rango</th>
                  <th scope="col" className={th}>Próximo</th>
                  <th scope="col" className={th}>Disponibles</th>
                  <th scope="col" className={th}>Uso</th>
                  <th scope="col" className={th}>Estado</th>
                  {puedeEditar && <th scope="col" className={th}><span className="sr-only">Acciones</span></th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-nh-border">
                {listaConsecutivos.map((c) => (
                  <tr key={c.id} className={cn('text-nh-text', c.estado === 'INACTIVO' && 'opacity-50')}>
                    <td className={cn(td, 'font-medium text-nh-strong')}>
                      {TIPOS_DOCUMENTO[c.tipoDocumento].titulo}
                      {c.resolucion && <span className="block font-mono text-[11px] font-normal text-nh-muted">Res. {c.resolucion.numero}</span>}
                    </td>
                    <td className={td}>{alcance(c)}</td>
                    <td className={cn(td, 'whitespace-nowrap font-mono')}>
                      {c.prefijo} {formatoEntero(c.rangoDesde)}–{formatoEntero(c.rangoHasta)}
                    </td>
                    <td className={cn(td, 'font-mono text-nh-strong')}>
                      {c.disponibles > 0 ? `${c.prefijo}${c.siguiente}` : '—'}
                    </td>
                    <td className={cn(td, 'font-mono')}>{formatoEntero(c.disponibles)}</td>
                    <td className={td}>
                      <BarraUso porcentaje={c.porcentajeUso} />
                    </td>
                    <td className={td}>
                      <Badge tono={c.estado === 'ACTIVO' ? 'exito' : 'neutro'}>{c.estado === 'ACTIVO' ? 'Activo' : 'Inactivo'}</Badge>
                    </td>
                    {puedeEditar && (
                      <td className={cn(td, 'text-right')}>
                        <Boton
                          variante="fantasma"
                          className="h-7 px-2 text-[12px]"
                          onClick={() =>
                            setAccion({
                              tipo: 'estado',
                              recurso: 'consecutivos',
                              id: c.id,
                              nombre: `el consecutivo ${c.prefijo} ${formatoEntero(c.rangoDesde)}–${formatoEntero(c.rangoHasta)}`,
                              activar: c.estado !== 'ACTIVO',
                            })
                          }
                        >
                          {c.estado === 'ACTIVO' ? 'Inactivar' : 'Activar'}
                        </Boton>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {accion?.tipo === 'resolucion' && <FormResolucion onGuardada={terminar} onCancelar={() => setAccion(null)} />}
      {accion?.tipo === 'consecutivo' && (
        <FormConsecutivo
          resoluciones={resoluciones.datos?.elementos ?? []}
          sucursales={sucursales.datos?.elementos ?? []}
          terminales={terminales.datos?.elementos ?? []}
          onGuardado={terminar}
          onCancelar={() => setAccion(null)}
        />
      )}
      {accion?.tipo === 'estado' && (
        <DialogoConfirmacion
          titulo={accion.activar ? 'Activar numeración' : 'Inactivar numeración'}
          textoConfirmar={accion.activar ? 'Activar' : 'Inactivar'}
          peligroso={!accion.activar}
          onCancelar={() => setAccion(null)}
          onConfirmar={async () => {
            await api(`/fiscal/${accion.recurso}/${accion.id}/estado`, { metodo: 'PATCH', cuerpo: { estado: accion.activar ? 'ACTIVO' : 'INACTIVO' } });
            terminar();
          }}
        >
          <p>
            ¿{accion.activar ? 'Activar' : 'Inactivar'} {accion.nombre}?
          </p>
          {!accion.activar && <p className="text-nh-muted">Los documentos que la usan no podrán emitirse con ella. Los números ya emitidos no se modifican.</p>}
        </DialogoConfirmacion>
      )}
    </div>
  );
}