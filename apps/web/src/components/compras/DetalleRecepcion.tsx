'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Ban, CheckCircle2, ClipboardList, EyeOff, FileText, Landmark, PackageCheck, Printer, ShieldCheck, TrendingDown } from 'lucide-react';
import { AprobacionRecepcion, RecepcionDetalle, RechazoRecepcion } from '@nohemi/contracts';
import { Alerta, AreaTexto, Badge, Boton, Campo, Card, Casilla, cn } from '@nohemi/ui';
import { Cargando } from '@/components/comun/Cargando';
import { DialogoConfirmacion } from '@/components/comun/DialogoConfirmacion';
import { Migas } from '@/components/comun/Migas';
import { useRecurso } from '@/hooks/useRecurso';
import { api } from '@/lib/api';
import { notificarCambioAlertas } from '@/lib/alertas/eventos';
import { formatoPorcentaje, rutaProducto } from '@/lib/catalogo';
import { DISCREPANCIAS, ESTADOS_RECEPCION, fechaOc, normalizarNumero } from '@/lib/compras';
import { formatoPesos } from '@/lib/formato';
import { erroresDeApi, erroresPorCampo } from '@/lib/formularios';
import { formatoCantidadInv, formatoCosto, formatoFechaHora } from '@/lib/inventario';
import { useSesion } from '@/lib/sesion/SesionProvider';

const th = 'px-2 py-2 text-left font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-top first:pl-4 last:pr-4';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** RF-08 · Recepción: conteo contra lo esperado, acta de discrepancias y decisión gerencial. */
export function DetalleRecepcion({ id }: { id: string }) {
  const { tienePermiso, usuarioId } = useSesion();
  const recepcion = useRecurso(UUID.test(id) ? `/compras/recepciones/${id}` : null, RecepcionDetalle);
  const [aceptar, setAceptar] = useState<Record<string, boolean>>({});
  const [costos, setCostos] = useState<Record<string, string>>({});
  const [flete, setFlete] = useState<string | null>(null);
  const [seguro, setSeguro] = useState<string | null>(null);
  const [cerrarSaldo, setCerrarSaldo] = useState(false);
  const [observacion, setObservacion] = useState('');
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [dialogo, setDialogo] = useState<'aprobar' | 'rechazar' | null>(null);
  const [motivo, setMotivo] = useState('');
  const [errorMotivo, setErrorMotivo] = useState<string | undefined>();
  const [aviso, setAviso] = useState<string | null>(null);

  if (!UUID.test(id) || (recepcion.error && !recepcion.datos)) {
    return (
      <div className="mx-auto max-w-xl pt-10">
        <Card icono={<PackageCheck size={20} strokeWidth={1.75} />} titulo="Recepción no encontrada" descripcion={recepcion.error ?? 'La dirección no corresponde a una recepción.'} />
      </div>
    );
  }
  const r = recepcion.datos;
  if (!r) return <Cargando mensaje="Cargando recepción…" />;

  const est = ESTADOS_RECEPCION[r.estado];
  const pendiente = r.estado === 'PENDIENTE_APROBACION';
  const propia = r.recibidoPorId === usuarioId;
  const decide = pendiente && !propia && !r.ciega;
  const puedeAprobar = decide && tienePermiso('recepcion:aprobar');
  const puedeRechazar = decide && tienePermiso('recepcion:anular');
  const acta = r.acta ?? [];
  const sobrantes = acta.filter((a) => a.tipo === 'SOBRANTE' && a.recepcionLineaId);
  const hayFaltantes = acta.some((a) => a.tipo === 'FALTANTE');
  const conCostos = r.valorFlete !== undefined;
  const linea = (lineaId: string | null) => r.lineasDetalle.find((l) => l.id === lineaId);

  const cuerpoAprobacion = () =>
    AprobacionRecepcion.safeParse({
      decisiones: sobrantes.map((a) => {
        const l = linea(a.recepcionLineaId);
        const ok = aceptar[a.id] ?? false;
        return {
          lineaId: a.recepcionLineaId,
          aceptar: ok,
          ...(ok && l && !l.lineaOcId ? { costoUnitarioBase: normalizarNumero(costos[a.id] ?? '') || undefined } : {}),
        };
      }),
      cerrarSaldo,
      ...(flete !== null ? { valorFlete: normalizarNumero(flete) || '0' } : {}),
      ...(seguro !== null ? { valorSeguro: normalizarNumero(seguro) || '0' } : {}),
      observacion,
    });

  const abrirAprobacion = () => {
    const d = cuerpoAprobacion();
    if (!d.success) {
      setErrores(erroresPorCampo(d.error.issues));
      return;
    }
    // Un producto no pedido que se acepta necesita su costo
    const sinCosto = sobrantes.find((a) => (aceptar[a.id] ?? false) && !linea(a.recepcionLineaId)?.lineaOcId && !normalizarNumero(costos[a.id] ?? ''));
    if (sinCosto) {
      setErrores({ [`costo-${sinCosto.id}`]: 'Indique el costo por unidad base para aceptarlo' });
      return;
    }
    setErrores({});
    setDialogo('aprobar');
  };

  const aprobar = async () => {
    const d = cuerpoAprobacion();
    if (!d.success) return;
    try {
      await api(`/compras/recepciones/${r.id}/aprobar`, { metodo: 'POST', cuerpo: d.data });
    } catch (e) {
      throw new Error(erroresDeApi(e).general ?? 'No fue posible aprobar la recepción');
    }
    setDialogo(null);
    setAviso(`${r.numero} aprobada: la mercancía aceptada entró al inventario y la factura ${r.facturaNumero ?? ''} quedó causada en Cuentas por Pagar.`);
    notificarCambioAlertas();
    await recepcion.recargar();
  };

  const rechazar = async () => {
    const v = RechazoRecepcion.safeParse({ motivo });
    if (!v.success) {
      setErrorMotivo(v.error.issues[0]?.message);
      throw new Error('Revise el motivo');
    }
    try {
      await api(`/compras/recepciones/${r.id}/rechazar`, { metodo: 'POST', cuerpo: v.data });
    } catch (e) {
      throw new Error(erroresDeApi(e).general ?? 'No fue posible rechazar la recepción');
    }
    setDialogo(null);
    setAviso(`${r.numero} rechazada: nada entró al inventario. La bodega puede registrar un nuevo conteo.`);
    notificarCambioAlertas();
    await recepcion.recargar();
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Inventario y Compras', href: '/inventario' }, { titulo: 'Recepciones', href: '/inventario/recepciones' }, { titulo: r.numero }]} />
      <header className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="font-mono text-sm font-semibold text-nh-primary-bright">{r.numero}</span>
            <Badge tono={est.tono}>{est.etiqueta}</Badge>
          </div>
          <h1 className="mt-0.5 text-xl font-semibold text-nh-strong">{r.proveedor.razonSocial}</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">
            Contra{' '}
            <Link href={`/inventario/compras/${r.ordenCompra.id}`} className="font-mono text-nh-primary-bright hover:underline">
              {r.ordenCompra.numero}
            </Link>{' '}
            · factura <span className="font-mono text-nh-strong">{r.facturaNumero ?? '—'}</span>
            {r.remisionProveedor && (
              <>
                {' '}
                · remisión <span className="font-mono">{r.remisionProveedor}</span>
              </>
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={`/imprimir/recepcion/${r.id}`} target="_blank" rel="noopener" className="inline-flex">
            <Boton variante="secundario" icono={<Printer size={15} />} tabIndex={-1}>
              {r.ciega ? 'Constancia de conteo' : 'Acta de recepción'}
            </Boton>
          </a>
          {puedeRechazar && (
            <Boton variante="peligro" icono={<Ban size={15} />} onClick={() => setDialogo('rechazar')}>
              Rechazar
            </Boton>
          )}
          {puedeAprobar && (
            <Boton icono={<CheckCircle2 size={15} />} onClick={abrirAprobacion}>
              Aprobar
            </Boton>
          )}
        </div>
      </header>

      {aviso && <Alerta tono="exito" icono={<CheckCircle2 size={15} />}>{aviso}</Alerta>}
      {r.ciega && pendiente && (
        <Alerta tono="info" icono={<EyeOff size={15} />}>
          Su conteo está en revisión gerencial. Cuando se apruebe, la mercancía entrará al inventario.
        </Alerta>
      )}
      {pendiente && propia && !r.ciega && (
        <Alerta tono="info" icono={<ShieldCheck size={15} />}>
          Usted recibió esta mercancía: el acta la debe decidir otro gerente (segregación de funciones).
        </Alerta>
      )}
      {r.observacion && (
        <Alerta tono={r.estado === 'RECHAZADA' ? 'peligro' : 'info'} icono={<FileText size={15} />}>
          {r.observacion}
        </Alerta>
      )}

      <dl className="grid gap-x-8 gap-y-3 text-[13px] sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <dt className="text-[11px] uppercase tracking-wider text-nh-muted">Bodega</dt>
          <dd className="text-nh-strong">
            {r.bodega.sucursal} · {r.bodega.nombre}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] uppercase tracking-wider text-nh-muted">Recibió</dt>
          <dd className="text-nh-strong">{r.recibidoPor}</dd>
          <dd className="font-mono text-[12px] text-nh-muted">{formatoFechaHora(r.creadoEn)}</dd>
        </div>
        <div>
          <dt className="text-[11px] uppercase tracking-wider text-nh-muted">Aprobó</dt>
          <dd className="text-nh-strong">{r.aprobadaPor ?? (r.estado === 'APROBADA' ? 'Automática (sin diferencias)' : '—')}</dd>
          {r.aprobadaEn && <dd className="font-mono text-[12px] text-nh-muted">{formatoFechaHora(r.aprobadaEn)}</dd>}
        </div>
        {conCostos && (
          <div>
            <dt className="text-[11px] uppercase tracking-wider text-nh-muted">Flete · seguro</dt>
            <dd className="font-mono text-nh-strong">
              {formatoPesos(r.valorFlete ?? '0')} · {formatoPesos(r.valorSeguro ?? '0')}
            </dd>
          </div>
        )}
      </dl>

      <Card icono={<PackageCheck size={20} strokeWidth={1.75} />} titulo={r.ciega ? 'Lo que usted contó' : 'Conteo frente a la orden'}>
        <div className="-mx-4 overflow-x-auto">
          <table className="w-full min-w-820px text-[12px] tabular-nums">
            <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
              <tr>
                <th scope="col" className={th}>Producto</th>
                {!r.ciega && <th scope="col" className={cn(th, 'text-right')}>Esperado</th>}
                <th scope="col" className={cn(th, 'text-right')}>Contado</th>
                <th scope="col" className={cn(th, 'text-right')}>Averiado</th>
                {!r.ciega && <th scope="col" className={cn(th, 'text-right')}>{r.estado === 'APROBADA' ? 'Ingresó' : 'Aceptable'}</th>}
                {conCostos && <th scope="col" className={cn(th, 'text-right')}>Costo OC</th>}
                {conCostos && r.estado === 'APROBADA' && <th scope="col" className={cn(th, 'text-right')}>Costo con gastos</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-nh-border">
              {r.lineasDetalle.map((l) => {
                const u = l.producto.unidadBase;
                const diferencia = l.esperadaBase !== undefined && Number(l.contadaBase) !== Number(l.esperadaBase);
                return (
                  <tr key={l.id} className="text-nh-text">
                    <td className={cn(td, 'max-w-[320px]')}>
                      <Link href={rutaProducto(l.producto.id)} className="font-mono font-semibold text-nh-strong hover:underline">
                        {l.producto.sku}
                      </Link>
                      {!l.lineaOcId && <Badge tono="alerta" className="ml-2">No pedido</Badge>}
                      <p className="truncate text-[11px] text-nh-muted">{l.producto.nombre}</p>
                      {l.series.length > 0 && <p className="font-mono text-[10px] text-nh-muted">Series: {l.series.join(', ')}</p>}
                    </td>
                    {!r.ciega && <td className={cn(td, 'whitespace-nowrap text-right font-mono text-nh-muted')}>{formatoCantidadInv(l.esperadaBase ?? 0)}</td>}
                    <td className={cn(td, 'whitespace-nowrap text-right font-mono font-semibold', diferencia ? 'text-nh-warning' : 'text-nh-strong')}>
                      {formatoCantidadInv(l.contadaBase)} <span className="font-normal text-nh-muted">{u}</span>
                    </td>
                    <td className={cn(td, 'whitespace-nowrap text-right font-mono', Number(l.averiadaBase) > 0 ? 'text-nh-danger' : 'text-nh-muted')}>{formatoCantidadInv(l.averiadaBase)}</td>
                    {!r.ciega && <td className={cn(td, 'whitespace-nowrap text-right font-mono text-nh-strong')}>{formatoCantidadInv(l.aceptadaBase ?? 0)}</td>}
                    {conCostos && <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>{l.costoOcBase ? formatoCosto(l.costoOcBase) : '—'}</td>}
                    {conCostos && r.estado === 'APROBADA' && <td className={cn(td, 'whitespace-nowrap text-right font-mono text-nh-strong')}>{l.costoEntradaBase ? formatoCosto(l.costoEntradaBase) : '—'}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {!r.ciega && (
        <Card
          icono={<ClipboardList size={20} strokeWidth={1.75} />}
          titulo="Acta de discrepancias"
          descripcion={acta.length === 0 ? 'Sin diferencias frente a la orden de compra.' : pendiente ? 'Decida los sobrantes: lo no aceptado se devuelve al proveedor y no se paga.' : undefined}
        >
          {acta.length > 0 && (
            <ul className="-mx-4 divide-y divide-nh-border border-y border-nh-border text-[12px]">
              {acta.map((a) => {
                const d = DISCREPANCIAS[a.tipo];
                const l = linea(a.recepcionLineaId);
                const esSobrante = a.tipo === 'SOBRANTE' && a.recepcionLineaId;
                return (
                  <li key={a.id} className="flex flex-wrap items-start gap-3 px-4 py-2.5">
                    <Badge tono={d.tono}>{d.etiqueta}</Badge>
                    <div className="min-w-0 flex-1">
                      <p>
                        <span className="font-mono font-semibold text-nh-strong">{a.producto.sku}</span>{' '}
                        <span className="font-mono text-nh-strong">
                          {formatoCantidadInv(a.cantidadBase)} {a.producto.unidadBase}
                        </span>
                      </p>
                      <p className="truncate text-[11px] text-nh-muted">{a.producto.nombre}</p>
                      {a.observacion && <p className="text-[11px] text-nh-text">“{a.observacion}”</p>}
                      {!pendiente && a.decididaPor && (
                        <p className="text-[11px] text-nh-muted">
                          {a.estado === 'APROBADO' ? (a.tipo === 'SOBRANTE' ? 'Aceptado' : 'Reconocido') : 'Rechazado'} por {a.decididaPor}
                        </p>
                      )}
                    </div>
                    {pendiente && esSobrante && puedeAprobar && (
                      <div className="flex flex-wrap items-end gap-3">
                        <Casilla etiqueta="Aceptar (entra y se paga)" checked={aceptar[a.id] ?? false} onChange={(e) => setAceptar((x) => ({ ...x, [a.id]: e.target.checked }))} />
                        {(aceptar[a.id] ?? false) && l && !l.lineaOcId && (
                          <Campo
                            etiqueta={`Costo por ${a.producto.unidadBase}`}
                            inputMode="decimal"
                            value={costos[a.id] ?? ''}
                            error={errores[`costo-${a.id}`]}
                            onChange={(e) => setCostos((x) => ({ ...x, [a.id]: e.target.value }))}
                            className="w-40 [&_input]:font-mono"
                          />
                        )}
                      </div>
                    )}
                    {!pendiente && <Badge tono={a.estado === 'RECHAZADO' ? 'peligro' : 'exito'}>{a.estado === 'RECHAZADO' ? 'Devuelto' : 'Decidido'}</Badge>}
                  </li>
                );
              })}
            </ul>
          )}
          {puedeAprobar && (
            <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              <Campo
                etiqueta="Flete facturado"
                inputMode="decimal"
                value={flete ?? r.valorFlete ?? ''}
                error={errores.valorFlete}
                ayuda="Se prorratea por valor al costo de lo aceptado"
                onChange={(e) => setFlete(e.target.value)}
                className="[&_input]:font-mono"
              />
              <Campo etiqueta="Seguro facturado" inputMode="decimal" value={seguro ?? r.valorSeguro ?? ''} error={errores.valorSeguro} onChange={(e) => setSeguro(e.target.value)} className="[&_input]:font-mono" />
              <AreaTexto etiqueta="Observación (opcional)" rows={2} maxLength={300} value={observacion} onChange={(e) => setObservacion(e.target.value)} className="xl:col-span-2" />
              {hayFaltantes && (
                <Casilla
                  etiqueta="El proveedor no entregará lo que falta: cerrar el saldo de la orden"
                  checked={cerrarSaldo}
                  onChange={(e) => setCerrarSaldo(e.target.checked)}
                  className="md:col-span-2 xl:col-span-4"
                />
              )}
            </div>
          )}
        </Card>
      )}

      {r.costos && r.costos.length > 0 && (
        <Card icono={<TrendingDown size={20} strokeWidth={1.75} />} titulo="Costos y margen" descripcion="Costo de entrada con gastos, costo promedio ponderado resultante y precio mínimo para respetar el margen de la categoría.">
          <div className="-mx-4 overflow-x-auto">
            <table className="w-full min-w-820px text-[12px] tabular-nums">
              <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                <tr>
                  <th scope="col" className={th}>Producto</th>
                  <th scope="col" className={cn(th, 'text-right')}>Costo entrada</th>
                  <th scope="col" className={cn(th, 'text-right')}>CPP anterior → nuevo</th>
                  <th scope="col" className={cn(th, 'text-right')}>Margen mín.</th>
                  <th scope="col" className={cn(th, 'text-right')}>Precio mínimo</th>
                  <th scope="col" className={cn(th, 'text-right')}>Precio vigente</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-nh-border">
                {r.costos.map((c) => (
                  <tr key={c.producto.id} className={cn('text-nh-text', c.erosiona && 'bg-nh-danger/5')}>
                    <td className={td}>
                      <span className="font-mono font-semibold text-nh-strong">{c.producto.sku}</span>
                      <p className="truncate text-[11px] text-nh-muted">{c.producto.nombre}</p>
                    </td>
                    <td className={cn(td, 'text-right font-mono')}>{formatoCosto(c.costoEntrada)}</td>
                    <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>
                      <span className="text-nh-muted">{formatoCosto(c.cppAnterior)}</span> → <span className="text-nh-strong">{formatoCosto(c.cppNuevo)}</span>
                    </td>
                    <td className={cn(td, 'text-right font-mono')}>{formatoPorcentaje(c.margenMinimoPct)}</td>
                    <td className={cn(td, 'text-right font-mono text-nh-strong')}>{formatoCosto(c.precioMinimo)}</td>
                    <td className={cn(td, 'text-right font-mono')}>
                      {c.precioVigente ? (
                        <span className={c.erosiona ? 'font-semibold text-nh-danger' : 'text-nh-success'}>{formatoCosto(c.precioVigente)}</span>
                      ) : (
                        <span className="font-sans text-nh-muted">Sin precio</span>
                      )}
                      {c.erosiona && <p className="font-sans text-[10px] text-nh-danger">Erosiona el margen mínimo</p>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {r.costos.some((c) => c.erosiona) && (
            <Alerta tono="peligro" icono={<AlertTriangle size={15} />} className="mt-3">
              El nuevo costo deja precios por debajo del margen mínimo: actualice las listas de precios antes de vender.
            </Alerta>
          )}
        </Card>
      )}

      {r.cuentaPorPagar && (
        <Card icono={<Landmark size={20} strokeWidth={1.75} />} titulo={`Cuenta por pagar · factura ${r.cuentaPorPagar.numero}`} descripcion="Causada automáticamente al aprobar la recepción. Las retenciones se liquidan en Cuentas por Pagar.">
          <dl className="grid gap-x-8 gap-y-3 text-[13px] sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <dt className="text-[11px] uppercase tracking-wider text-nh-muted">Subtotal (con gastos)</dt>
              <dd className="font-mono text-nh-strong">{formatoPesos(r.cuentaPorPagar.subtotal)}</dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase tracking-wider text-nh-muted">IVA</dt>
              <dd className="font-mono text-nh-strong">{formatoPesos(r.cuentaPorPagar.impuestos)}</dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase tracking-wider text-nh-muted">Total a pagar</dt>
              <dd className="font-mono text-lg font-semibold text-nh-strong">{formatoPesos(r.cuentaPorPagar.total)}</dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase tracking-wider text-nh-muted">Vence</dt>
              <dd className="font-mono text-nh-strong">{fechaOc(r.cuentaPorPagar.fechaVencimiento)}</dd>
              {r.cuentaPorPagar.prontoPagoHasta && (
                <dd className="text-[12px] text-nh-muted">
                  {formatoPorcentaje(r.cuentaPorPagar.prontoPagoPct)} de descuento pagando hasta {fechaOc(r.cuentaPorPagar.prontoPagoHasta)}
                </dd>
              )}
            </div>
          </dl>
        </Card>
      )}

      {dialogo === 'aprobar' && (
        <DialogoConfirmacion titulo={`Aprobar ${r.numero}`} textoConfirmar="Aprobar recepción" onConfirmar={aprobar} onCancelar={() => setDialogo(null)}>
          <p>
            Entra al inventario lo aceptado, al costo de la orden con el flete y el seguro prorrateados; se recalcula el costo promedio y se causa la factura{' '}
            <strong className="font-mono text-nh-strong">{r.facturaNumero}</strong> en Cuentas por Pagar.
          </p>
          {sobrantes.some((a) => !(aceptar[a.id] ?? false)) && <p className="mt-2 text-nh-warning">Los sobrantes no aceptados se devuelven al proveedor.</p>}
          {cerrarSaldo && <p className="mt-2 text-nh-warning">La orden dejará de esperar lo que falta.</p>}
        </DialogoConfirmacion>
      )}
      {dialogo === 'rechazar' && (
        <DialogoConfirmacion
          titulo={`Rechazar ${r.numero}`}
          textoConfirmar="Rechazar recepción"
          peligroso
          onConfirmar={rechazar}
          onCancelar={() => {
            setDialogo(null);
            setErrorMotivo(undefined);
          }}
        >
          <p>Nada entra al inventario ni se causa. La bodega podrá registrar un nuevo conteo de la orden.</p>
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
    </div>
  );
}