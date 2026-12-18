'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Ban, CheckCircle2, ClipboardList, Info, ShieldCheck, XCircle } from 'lucide-react';
import { AjusteDetalle, NOMBRES_MOTIVO_AJUSTE, RechazoAjuste } from '@nohemi/contracts';
import { Alerta, AreaTexto, Badge, Boton, Card, Dialogo, cn } from '@nohemi/ui';
import { Cargando } from '@/components/comun/Cargando';
import { DialogoConfirmacion } from '@/components/comun/DialogoConfirmacion';
import { Migas } from '@/components/comun/Migas';
import { useRecurso } from '@/hooks/useRecurso';
import { api } from '@/lib/api';
import { rutaProducto } from '@/lib/catalogo';
import { formatoPesos, normalizarMonto } from '@/lib/formato';
import { erroresDeApi } from '@/lib/formularios';
import { ESTADOS_AJUSTE, formatoCantidadInv, formatoCosto, formatoFechaHora, rutaKardex } from '@/lib/inventario';
import { useSesion } from '@/lib/sesion/SesionProvider';

const th = 'px-2 py-2 text-left font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-top first:pl-4 last:pr-4';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** RF-11 · Detalle del ajuste: quien aprueba valoriza las entradas sin costo y decide. */
export function DetalleAjuste({ id, recienCreado }: { id: string; recienCreado: boolean }) {
  const { tienePermiso, tieneCapacidad, usuarioId } = useSesion();
  const ajuste = useRecurso(UUID.test(id) ? `/inventario/ajustes/${id}` : null, AjusteDetalle);
  const [costos, setCostos] = useState<Record<string, string>>({});
  const [aviso, setAviso] = useState<{ tono: 'exito' | 'peligro'; texto: string } | null>(
    recienCreado ? { tono: 'exito', texto: 'Ajuste enviado a aprobación. El Kardex no cambia hasta que se apruebe.' } : null,
  );
  const [dialogo, setDialogo] = useState<'rechazar' | 'anular' | null>(null);
  const [motivo, setMotivo] = useState('');
  const [errorMotivo, setErrorMotivo] = useState<string | undefined>();
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (recienCreado) window.history.replaceState(null, '', window.location.pathname);
  }, [recienCreado]);

  if (!UUID.test(id) || (ajuste.error && !ajuste.datos)) {
    return (
      <div className="mx-auto max-w-xl pt-10">
        <Card icono={<ClipboardList size={20} strokeWidth={1.75} />} titulo="Ajuste no encontrado" descripcion={ajuste.error ?? 'La dirección no corresponde a un ajuste.'} />
      </div>
    );
  }
  const a = ajuste.datos;
  if (!a) return <Cargando mensaje="Cargando ajuste…" />;

  const pendiente = a.estado === 'PENDIENTE';
  const propio = a.solicitadoPor.id === usuarioId;
  const puedeDecidir = pendiente && tienePermiso('ajustes:aprobar') && !propio;
  const valoriza = puedeDecidir && tieneCapacidad('campo:ver_costos');
  const verCostos = a.lineasDetalle.some((l) => l.costoUnitario !== undefined);
  const estado = ESTADOS_AJUSTE[a.estado];

  const aprobar = async () => {
    setEnviando(true);
    setAviso(null);
    try {
      const lista = Object.entries(costos)
        .filter(([, v]) => v.trim())
        .map(([productoId, v]) => ({ productoId, costoUnitario: normalizarMonto(v) }));
      await api(`/inventario/ajustes/${a.id}/aprobar`, { metodo: 'POST', cuerpo: { costos: lista } });
      setAviso({ tono: 'exito', texto: `Ajuste ${a.numero} aprobado: los movimientos ya están en el Kardex.` });
      await ajuste.recargar();
    } catch (e) {
      setAviso({ tono: 'peligro', texto: erroresDeApi(e).general ?? 'No fue posible aprobar' });
    }
    setEnviando(false);
  };

  const rechazar = async () => {
    const r = RechazoAjuste.safeParse({ motivo });
    if (!r.success) return setErrorMotivo(r.error.issues[0]?.message);
    await api(`/inventario/ajustes/${a.id}/rechazar`, { metodo: 'POST', cuerpo: r.data });
    setDialogo(null);
    setAviso({ tono: 'exito', texto: `Ajuste ${a.numero} rechazado.` });
    await ajuste.recargar();
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Inventario y Compras', href: '/inventario' }, { titulo: 'Ajustes', href: '/inventario/ajustes' }, { titulo: a.numero }]} />
      <header className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="font-mono text-sm font-semibold text-nh-primary-bright">{a.numero}</span>
            <Badge tono={estado.tono}>{estado.etiqueta}</Badge>
          </div>
          <h1 className="mt-0.5 text-xl font-semibold text-nh-strong">
            {NOMBRES_MOTIVO_AJUSTE[a.motivo]} · {a.bodega.nombre}
          </h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">{a.justificacion}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {pendiente && propio && tienePermiso('ajustes:crear') && (
            <Boton variante="secundario" icono={<Ban size={15} />} onClick={() => setDialogo('anular')}>
              Anular propuesta
            </Boton>
          )}
          {puedeDecidir && (
            <>
              <Boton variante="peligro" icono={<XCircle size={15} />} onClick={() => setDialogo('rechazar')} disabled={enviando}>
                Rechazar
              </Boton>
              <Boton icono={<CheckCircle2 size={15} />} cargando={enviando} onClick={() => void aprobar()}>
                Aprobar y aplicar al Kardex
              </Boton>
            </>
          )}
        </div>
      </header>

      {aviso && (
        <Alerta tono={aviso.tono} icono={aviso.tono === 'exito' ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}>
          {aviso.texto}
        </Alerta>
      )}
      {pendiente && propio && tienePermiso('ajustes:aprobar') && (
        <Alerta tono="info" icono={<ShieldCheck size={15} />}>
          Usted propuso este ajuste: lo debe aprobar otra persona (segregación de funciones).
        </Alerta>
      )}
      {a.motivoRechazo && (
        <Alerta tono="peligro" icono={<XCircle size={15} />}>
          Rechazado por {a.aprobadoPor?.nombre}: {a.motivoRechazo}
        </Alerta>
      )}
      {valoriza && a.lineasDetalle.some((l) => Number(l.cantidadBase) > 0) && (
        <Alerta tono="info" icono={<Info size={15} />}>
          Las entradas sin costo toman el costo promedio vigente; el inventario inicial exige costo. Escríbalo por unidad base.
        </Alerta>
      )}

      <dl className="grid gap-x-8 gap-y-2 text-[13px] sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <dt className="text-[11px] uppercase tracking-wider text-nh-muted">Propuso</dt>
          <dd className="text-nh-strong">{a.solicitadoPor.nombre}</dd>
          <dd className="font-mono text-[12px] text-nh-muted">{formatoFechaHora(a.creadoEn)}</dd>
        </div>
        <div>
          <dt className="text-[11px] uppercase tracking-wider text-nh-muted">Decidió</dt>
          <dd className="text-nh-strong">{a.aprobadoPor?.nombre ?? (a.estado === 'ANULADO' ? 'Anulado por quien propuso' : '—')}</dd>
          {a.decididoEn && <dd className="font-mono text-[12px] text-nh-muted">{formatoFechaHora(a.decididoEn)}</dd>}
        </div>
        <div>
          <dt className="text-[11px] uppercase tracking-wider text-nh-muted">Bodega</dt>
          <dd className="text-nh-strong">
            {a.bodega.nombre} <span className="font-mono text-[12px] text-nh-muted">{a.bodega.codigo}</span>
          </dd>
        </div>
        {a.conteo && (
          <div>
            <dt className="text-[11px] uppercase tracking-wider text-nh-muted">Origen</dt>
            <dd>
              <Link href={`/inventario/conteos/${a.conteo.id}`} className="font-mono text-nh-primary-bright hover:underline">
                Conteo {a.conteo.numero}
              </Link>
            </dd>
          </div>
        )}
        {verCostos && (
          <div>
            <dt className="text-[11px] uppercase tracking-wider text-nh-muted">Impacto en inventario</dt>
            <dd className={cn('font-mono text-base font-semibold', a.valorTotal && Number(a.valorTotal) < 0 ? 'text-nh-danger' : 'text-nh-strong')}>
              {a.valorTotal ? formatoPesos(a.valorTotal) : 'Por valorizar'}
            </dd>
          </div>
        )}
      </dl>

      <Card icono={<ClipboardList size={20} strokeWidth={1.75} />} titulo={`${a.lineas} producto${a.lineas === 1 ? '' : 's'}`}>
        <div className="-mx-4 overflow-x-auto">
          <table className="w-full min-w-900px text-[12px] tabular-nums">
            <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
              <tr>
                <th scope="col" className={th}>Producto</th>
                <th scope="col" className={cn(th, 'text-right')}>Cantidad</th>
                <th scope="col" className={cn(th, 'text-right')}>{pendiente ? 'Disponible hoy' : 'Disponible'}</th>
                <th scope="col" className={th}>Series</th>
                {verCostos && (
                  <>
                    <th scope="col" className={cn(th, 'text-right')}>CPP vigente</th>
                    <th scope="col" className={cn(th, 'w-40 text-right')}>Costo unit.</th>
                    <th scope="col" className={cn(th, 'text-right')}>Costo total</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-nh-border">
              {a.lineasDetalle.map((l) => {
                const entra = Number(l.cantidadBase) > 0;
                const insuficiente = pendiente && !entra && Math.abs(Number(l.cantidadBase)) > Number(l.disponible);
                return (
                  <tr key={l.id} className="text-nh-text">
                    <td className={cn(td, 'max-w-300px')}>
                      <Link href={rutaProducto(l.producto.id)} className="font-mono font-semibold text-nh-strong hover:underline">
                        {l.producto.sku}
                      </Link>
                      <p className="truncate text-[11px] text-nh-muted">{l.producto.nombre}</p>
                      {a.estado === 'APROBADO' && (
                        <Link href={rutaKardex(l.producto.id, a.bodega.id)} className="text-[11px] text-nh-primary-bright hover:underline">
                          Ver Kardex
                        </Link>
                      )}
                    </td>
                    <td className={cn(td, 'whitespace-nowrap text-right font-mono font-semibold', entra ? 'text-nh-success' : 'text-nh-danger')}>
                      {entra ? '+' : '−'}
                      {formatoCantidadInv(Math.abs(Number(l.cantidadBase)))} <span className="font-normal text-nh-muted">{l.producto.unidadBase.codigo}</span>
                    </td>
                    <td className={cn(td, 'text-right font-mono', insuficiente ? 'text-nh-danger' : 'text-nh-muted')}>
                      {formatoCantidadInv(l.disponible)}
                      {insuficiente && <p className="text-[11px]">Insuficiente</p>}
                    </td>
                    <td className={cn(td, 'max-w-220px')}>
                      {l.series.length ? <span className="font-mono text-[11px] text-nh-text">{l.series.join(', ')}</span> : <span className="text-[11px] text-nh-muted">—</span>}
                    </td>
                    {verCostos && (
                      <>
                        <td className={cn(td, 'whitespace-nowrap text-right font-mono text-nh-muted')}>{l.cpp !== undefined ? formatoCosto(l.cpp) : ''}</td>
                        <td className={cn(td, 'text-right')}>
                          {valoriza && entra ? (
                            <input
                              aria-label={`Costo unitario de ${l.producto.sku}`}
                              inputMode="decimal"
                              placeholder={l.costoUnitario ? formatoCosto(l.costoUnitario) : Number(l.cpp) > 0 && a.motivo !== 'INVENTARIO_INICIAL' ? `CPP ${formatoCosto(l.cpp ?? '0')}` : 'Requerido'}
                              value={costos[l.producto.id] ?? ''}
                              onChange={(e) => setCostos((c) => ({ ...c, [l.producto.id]: e.target.value }))}
                              className="h-8 w-36 rounded-md border border-nh-border bg-nh-canvas px-2 text-right font-mono text-[13px] text-nh-strong outline-none placeholder:font-sans placeholder:text-[11px] focus:border-nh-primary-bright focus:ring-1 focus:ring-nh-primary-bright"
                            />
                          ) : (
                            <span className="whitespace-nowrap font-mono">
                              {l.costoUnitario ? formatoCosto(l.costoUnitario) : entra ? 'Por asignar' : pendiente ? 'Al CPP' : '—'}
                            </span>
                          )}
                        </td>
                        <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>{l.costoTotal ? formatoPesos(l.costoTotal) : '—'}</td>
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {dialogo === 'anular' && (
        <DialogoConfirmacion
          titulo={`Anular ${a.numero}`}
          textoConfirmar="Anular propuesta"
          peligroso
          onCancelar={() => setDialogo(null)}
          onConfirmar={async () => {
            await api(`/inventario/ajustes/${a.id}/anular`, { metodo: 'POST' });
            setDialogo(null);
            setAviso({ tono: 'exito', texto: `Propuesta ${a.numero} anulada.` });
            await ajuste.recargar();
          }}
        >
          La propuesta queda anulada y no se podrá aprobar. El Kardex no cambia.
        </DialogoConfirmacion>
      )}
      {dialogo === 'rechazar' && (
        <Dialogo
          titulo={`Rechazar ${a.numero}`}
          descripcion="Quien propuso verá este motivo. El Kardex no cambia."
          icono={<XCircle size={18} strokeWidth={1.75} />}
          onCerrar={() => setDialogo(null)}
          pie={
            <>
              <Boton variante="secundario" onClick={() => setDialogo(null)}>
                Cancelar
              </Boton>
              <Boton
                variante="peligro"
                onClick={() =>
                  void rechazar().catch((e: unknown) => setErrorMotivo(e instanceof Error ? e.message : 'No fue posible rechazar'))
                }
              >
                Rechazar ajuste
              </Boton>
            </>
          }
        >
          <AreaTexto
            etiqueta="Motivo del rechazo"
            data-autofocus
            rows={3}
            maxLength={500}
            value={motivo}
            error={errorMotivo}
            onChange={(e) => {
              setMotivo(e.target.value);
              setErrorMotivo(undefined);
            }}
          />
        </Dialogo>
      )}
    </div>
  );
}