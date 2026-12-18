'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowRight, Ban, CheckCircle2, Clock, EyeOff, PackageCheck, Printer, Search, Truck } from 'lucide-react';
import { type CuentaInvestigacion, type DecisionInvestigacion, MotivoTraslado, NOMBRES_DECISION_INVESTIGACION, ResolucionInvestigacion, TrasladoDetalle } from '@nohemi/contracts';
import { Alerta, AreaTexto, Badge, Boton, Card, cn } from '@nohemi/ui';
import { Cargando } from '@/components/comun/Cargando';
import { DialogoConfirmacion } from '@/components/comun/DialogoConfirmacion';
import { Migas } from '@/components/comun/Migas';
import { useRecurso } from '@/hooks/useRecurso';
import { api } from '@/lib/api';
import { notificarCambioAlertas } from '@/lib/alertas/eventos';
import { rutaProducto } from '@/lib/catalogo';
import { formatoPesos } from '@/lib/formato';
import { erroresDeApi } from '@/lib/formularios';
import { formatoCantidadInv, formatoCosto, formatoFechaHora } from '@/lib/inventario';
import { useSesion } from '@/lib/sesion/SesionProvider';
import { ESTADOS_INVESTIGACION, ESTADOS_TRASLADO, tiempoLimite } from '@/lib/traslados';

const th = 'px-2 py-2 text-left font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-top first:pl-4 last:pr-4';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** RF-10 · Traslado: lo despachado, lo recibido, los faltantes en investigación y su resolución. */
export function DetalleTraslado({ id, recienCreado }: { id: string; recienCreado: boolean }) {
  const { tienePermiso, usuarioId } = useSesion();
  const traslado = useRecurso(UUID.test(id) ? `/inventario/traslados/${id}` : null, TrasladoDetalle);
  const [aviso, setAviso] = useState<string | null>(recienCreado ? 'Traslado despachado: la mercancía ya salió del origen y está en tránsito. Imprima la guía para el transportador.' : null);
  const [anular, setAnular] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [errorMotivo, setErrorMotivo] = useState<string | undefined>();
  const [resolviendo, setResolviendo] = useState<CuentaInvestigacion | null>(null);
  const [decision, setDecision] = useState<DecisionInvestigacion>('ENCONTRADO');
  const [resolucion, setResolucion] = useState('');
  const [errorResolucion, setErrorResolucion] = useState<string | undefined>();

  useEffect(() => {
    if (recienCreado) window.history.replaceState(null, '', window.location.pathname);
  }, [recienCreado]);

  if (!UUID.test(id) || (traslado.error && !traslado.datos)) {
    return (
      <div className="mx-auto max-w-xl pt-10">
        <Card icono={<Truck size={20} strokeWidth={1.75} />} titulo="Traslado no encontrado" descripcion={traslado.error ?? 'La dirección no corresponde a un traslado.'} />
      </div>
    );
  }
  const t = traslado.datos;
  if (!t) return <Cargando mensaje="Cargando traslado…" />;

  const est = ESTADOS_TRASLADO[t.estado];
  const enTransito = t.estado === 'EN_TRANSITO';
  const involucrado = usuarioId === t.despachadoPorId || usuarioId === t.responsableTransporteId;
  const puedeRecibir = enTransito && tienePermiso('traslados:crear') && !involucrado;
  const puedeAnular = enTransito && tienePermiso('traslados:aprobar');
  const puedeResolver = tienePermiso('traslados:aprobar');
  const conCostos = t.valor !== undefined;

  const ejecutarAnulacion = async () => {
    const v = MotivoTraslado.safeParse({ motivo });
    if (!v.success) {
      setErrorMotivo(v.error.issues[0]?.message);
      throw new Error('Revise el motivo');
    }
    try {
      await api(`/inventario/traslados/${t.id}/anular`, { metodo: 'POST', cuerpo: v.data });
    } catch (e) {
      throw new Error(erroresDeApi(e).general ?? 'No fue posible anular el traslado');
    }
    setAnular(false);
    setAviso(`${t.numero} anulado: la mercancía volvió a ${t.origen.nombre}.`);
    notificarCambioAlertas();
    await traslado.recargar();
  };

  const ejecutarResolucion = async () => {
    if (!resolviendo) return;
    const v = ResolucionInvestigacion.safeParse({ decision, resolucion });
    if (!v.success) {
      setErrorResolucion(v.error.issues[0]?.message);
      throw new Error('Revise la resolución');
    }
    try {
      await api(`/inventario/traslados/investigaciones/${resolviendo.id}/resolver`, { metodo: 'POST', cuerpo: v.data });
    } catch (e) {
      throw new Error(erroresDeApi(e).general ?? 'No fue posible resolver la investigación');
    }
    setAviso(
      decision === 'ENCONTRADO'
        ? `${resolviendo.producto.sku}: la mercancía encontrada ingresó a ${t.destino.nombre}.`
        : `${resolviendo.producto.sku}: se dio de baja a cargo de ${resolviendo.responsable.nombre}.`,
    );
    setResolviendo(null);
    setResolucion('');
    notificarCambioAlertas();
    await traslado.recargar();
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Inventario y Compras', href: '/inventario' }, { titulo: 'Traslados', href: '/inventario/traslados' }, { titulo: t.numero }]} />
      <header className="flex flex-wrap items-start gap-3">
        <div className="min-w-64 flex-1">
          <div className="flex items-center gap-2">
            <span className="font-mono text-sm font-semibold text-nh-primary-bright">{t.numero}</span>
            <Badge tono={est.tono}>{est.etiqueta}</Badge>
            {t.vencido && <Badge tono="peligro">Vencido</Badge>}
          </div>
          <h1 className="mt-0.5 flex flex-wrap items-center gap-2 text-xl font-semibold text-nh-strong">
            {t.origen.nombre} <ArrowRight size={18} className="text-nh-muted" aria-hidden /> {t.destino.nombre}
          </h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">
            {t.origen.sucursal} ({t.origen.codigo}) → {t.destino.sucursal} ({t.destino.codigo})
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!t.ciega && t.estado !== 'ANULADO' && (
            <a href={`/imprimir/traslado/${t.id}`} target="_blank" rel="noopener" className="inline-flex">
              <Boton variante="secundario" icono={<Printer size={15} />} tabIndex={-1}>
                Guía de traslado
              </Boton>
            </a>
          )}
          {puedeAnular && (
            <Boton variante="peligro" icono={<Ban size={15} />} onClick={() => setAnular(true)}>
              Anular
            </Boton>
          )}
          {puedeRecibir && (
            <Link href={`/inventario/traslados/${t.id}/recibir`} className="inline-flex">
              <Boton icono={<PackageCheck size={15} />} tabIndex={-1}>
                Confirmar recepción
              </Boton>
            </Link>
          )}
        </div>
      </header>

      {aviso && <Alerta tono="exito" icono={<CheckCircle2 size={15} />}>{aviso}</Alerta>}
      {t.ciega && (
        <Alerta tono="info" icono={<EyeOff size={15} />}>
          Recepción ciega: cuente lo que llegó con «Confirmar recepción». Lo que no cuente quedará como faltante a cargo del responsable del transporte.
        </Alerta>
      )}
      {enTransito && involucrado && tienePermiso('traslados:crear') && (
        <Alerta tono="info" icono={<Truck size={15} />}>
          Usted despachó o transporta este traslado: la recepción la confirma otra persona en el destino.
        </Alerta>
      )}
      {t.vencido && (
        <Alerta tono="peligro" icono={<Clock size={15} />}>
          El destino no ha confirmado la recepción: {tiempoLimite(t.limiteConfirmacion)}. Verifique con {t.responsableTransporte} dónde está la mercancía.
        </Alerta>
      )}
      {t.observacion && <Alerta tono="info" icono={<AlertTriangle size={15} />}>{t.observacion}</Alerta>}

      <dl className="grid gap-x-8 gap-y-3 text-[13px] sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <dt className="text-[11px] uppercase tracking-wider text-nh-muted">Despachó</dt>
          <dd className="text-nh-strong">{t.despachadoPor}</dd>
          <dd className="font-mono text-[12px] text-nh-muted">{formatoFechaHora(t.despachadoEn)}</dd>
        </div>
        <div>
          <dt className="text-[11px] uppercase tracking-wider text-nh-muted">Responsable del transporte</dt>
          <dd className="text-nh-strong">{t.responsableTransporte}</dd>
          {(t.transportador || t.vehiculoPlaca) && <dd className="text-[12px] text-nh-muted">{[t.transportador, t.vehiculoPlaca && `placa ${t.vehiculoPlaca}`].filter(Boolean).join(' · ')}</dd>}
        </div>
        <div>
          <dt className="text-[11px] uppercase tracking-wider text-nh-muted">{enTransito ? 'Límite para confirmar' : 'Recibió'}</dt>
          {enTransito ? (
            <>
              <dd className={cn('font-mono', t.vencido ? 'text-nh-danger' : 'text-nh-strong')}>{formatoFechaHora(t.limiteConfirmacion)}</dd>
              <dd className="text-[12px] text-nh-muted">{tiempoLimite(t.limiteConfirmacion)}</dd>
            </>
          ) : (
            <>
              <dd className="text-nh-strong">{t.recibidoPor ?? '—'}</dd>
              {t.recibidoEn && <dd className="font-mono text-[12px] text-nh-muted">{formatoFechaHora(t.recibidoEn)}</dd>}
            </>
          )}
        </div>
        {conCostos && (
          <div>
            <dt className="text-[11px] uppercase tracking-wider text-nh-muted">Valor al costo</dt>
            <dd className="font-mono text-nh-strong">{formatoPesos(t.valor ?? '0')}</dd>
          </div>
        )}
      </dl>

      <Card icono={<Truck size={20} strokeWidth={1.75} />} titulo="Mercancía">
        <div className="-mx-4 overflow-x-auto">
          <table className="w-full min-w-760px text-[12px] tabular-nums">
            <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
              <tr>
                <th scope="col" className={th}>Producto</th>
                {!t.ciega && <th scope="col" className={cn(th, 'text-right')}>Enviado</th>}
                <th scope="col" className={cn(th, 'text-right')}>Recibido</th>
                {!t.ciega && !enTransito && <th scope="col" className={cn(th, 'text-right')}>Faltante</th>}
                {conCostos && <th scope="col" className={cn(th, 'text-right')}>Costo unit.</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-nh-border">
              {t.lineasDetalle.map((l) => {
                const faltante = l.enviadaBase !== undefined && l.recibidaBase !== null ? Number(l.enviadaBase) - Number(l.recibidaBase) : 0;
                return (
                  <tr key={l.id} className="text-nh-text">
                    <td className={cn(td, 'max-w-340px')}>
                      <Link href={rutaProducto(l.producto.id)} className="font-mono font-semibold text-nh-strong hover:underline">
                        {l.producto.sku}
                      </Link>
                      <p className="truncate text-[11px] text-nh-muted">{l.producto.nombre}</p>
                      {l.seriesEnviadas && l.seriesEnviadas.length > 0 && <p className="font-mono text-[10px] text-nh-muted">Series: {l.seriesEnviadas.join(', ')}</p>}
                    </td>
                    {!t.ciega && (
                      <td className={cn(td, 'whitespace-nowrap text-right font-mono font-semibold text-nh-strong')}>
                        {formatoCantidadInv(l.enviadaBase ?? 0)} <span className="font-normal text-nh-muted">{l.producto.unidadBase}</span>
                      </td>
                    )}
                    <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>{l.recibidaBase === null ? <span className="text-nh-muted">pendiente</span> : formatoCantidadInv(l.recibidaBase)}</td>
                    {!t.ciega && !enTransito && <td className={cn(td, 'whitespace-nowrap text-right font-mono', faltante > 0 ? 'font-semibold text-nh-danger' : 'text-nh-muted')}>{faltante > 0 ? formatoCantidadInv(faltante) : '—'}</td>}
                    {conCostos && <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>{formatoCosto(l.costoUnitario ?? '0')}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {t.investigacion.length > 0 && (
        <Card icono={<Search size={20} strokeWidth={1.75} />} titulo="Cuentas de investigación" descripcion="Faltantes retenidos en la bodega virtual de investigación a cargo del responsable del transporte.">
          <ul className="-mx-4 divide-y divide-nh-border border-y border-nh-border text-[12px]">
            {t.investigacion.map((c) => {
              const e = ESTADOS_INVESTIGACION[c.estado];
              return (
                <li key={c.id} className="flex flex-wrap items-start gap-3 px-4 py-2.5">
                  <Badge tono={e.tono}>{e.etiqueta}</Badge>
                  <div className="min-w-0 flex-1">
                    <p>
                      <span className="font-mono font-semibold text-nh-strong">{c.producto.sku}</span>{' '}
                      <span className="font-mono text-nh-strong">
                        {formatoCantidadInv(c.cantidadBase)} {c.producto.unidadBase}
                      </span>
                      {c.valor !== undefined && <span className="font-mono text-nh-muted"> · {formatoPesos(c.valor)}</span>}
                    </p>
                    <p className="text-[11px] text-nh-muted">A cargo de {c.responsable.nombre}</p>
                    {c.series.length > 0 && <p className="font-mono text-[10px] text-nh-muted">Series: {c.series.join(', ')}</p>}
                    {c.resolucion && (
                      <p className="text-[11px] text-nh-text">
                        “{c.resolucion}” — {c.resueltaPor}
                        {c.resueltaEn ? `, ${formatoFechaHora(c.resueltaEn)}` : ''}
                      </p>
                    )}
                  </div>
                  {c.estado === 'PENDIENTE' && puedeResolver && c.responsable.id !== usuarioId && (
                    <Boton variante="secundario" onClick={() => setResolviendo(c)}>
                      Resolver
                    </Boton>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {anular && (
        <DialogoConfirmacion
          titulo={`Anular ${t.numero}`}
          textoConfirmar="Anular y devolver al origen"
          peligroso
          onConfirmar={ejecutarAnulacion}
          onCancelar={() => {
            setAnular(false);
            setErrorMotivo(undefined);
          }}
        >
          <p>La mercancía en tránsito vuelve al inventario de {t.origen.nombre}. Use esta opción si el despacho fue un error o el viaje se canceló.</p>
          <AreaTexto
            etiqueta="Motivo"
            rows={3}
            maxLength={300}
            autoFocus
            value={motivo}
            error={errorMotivo}
            onChange={(e) => {
              setMotivo(e.target.value);
              setErrorMotivo(undefined);
            }}
          />
        </DialogoConfirmacion>
      )}
      {resolviendo && (
        <DialogoConfirmacion
          titulo={`Resolver faltante de ${resolviendo.producto.sku}`}
          textoConfirmar="Resolver"
          peligroso={decision === 'CARGO_RESPONSABLE'}
          onConfirmar={ejecutarResolucion}
          onCancelar={() => {
            setResolviendo(null);
            setErrorResolucion(undefined);
          }}
        >
          <p>
            Faltan <strong className="font-mono text-nh-strong">{formatoCantidadInv(resolviendo.cantidadBase)} {resolviendo.producto.unidadBase}</strong> a cargo de {resolviendo.responsable.nombre}.
          </p>
          <fieldset className="mt-3 space-y-2">
            <legend className="sr-only">Decisión</legend>
            {(['ENCONTRADO', 'CARGO_RESPONSABLE'] as const).map((d) => (
              <label key={d} className={cn('flex cursor-pointer items-start gap-2 rounded-md border p-2.5 text-[13px]', decision === d ? 'border-nh-primary-bright bg-nh-primary/10' : 'border-nh-border')}>
                <input type="radio" name="decision" value={d} checked={decision === d} onChange={() => setDecision(d)} className="mt-0.5 accent-nh-primary-bright" />
                <span className="text-nh-strong">{NOMBRES_DECISION_INVESTIGACION[d]}</span>
              </label>
            ))}
          </fieldset>
          <AreaTexto
            etiqueta="Resolución"
            rows={3}
            maxLength={500}
            value={resolucion}
            error={errorResolucion}
            placeholder={decision === 'ENCONTRADO' ? 'Dónde apareció la mercancía' : 'Hallazgos y acuerdo de descuento con el responsable'}
            onChange={(e) => {
              setResolucion(e.target.value);
              setErrorResolucion(undefined);
            }}
            className="mt-3"
          />
        </DialogoConfirmacion>
      )}
    </div>
  );
}