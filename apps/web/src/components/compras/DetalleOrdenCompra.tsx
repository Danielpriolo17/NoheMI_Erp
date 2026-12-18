'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Ban, CheckCircle2, EyeOff, FileText, Lock, PackageCheck, Pencil, Printer, ShieldCheck } from 'lucide-react';
import { MotivoOc, OcDetalle } from '@nohemi/contracts';
import { Alerta, AreaTexto, Badge, Boton, Card, cn } from '@nohemi/ui';
import { Cargando } from '@/components/comun/Cargando';
import { DialogoConfirmacion } from '@/components/comun/DialogoConfirmacion';
import { Migas } from '@/components/comun/Migas';
import { useRecurso } from '@/hooks/useRecurso';
import { api } from '@/lib/api';
import { formatoCantidad, formatoPorcentaje, rutaProducto } from '@/lib/catalogo';
import { ESTADOS_OC, ESTADOS_RECEPCION, fechaOc } from '@/lib/compras';
import { formatoPesos } from '@/lib/formato';
import { erroresDeApi } from '@/lib/formularios';
import { formatoCantidadInv, formatoCosto, formatoFechaHora } from '@/lib/inventario';
import { useSesion } from '@/lib/sesion/SesionProvider';

const th = 'px-2 py-2 text-left font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-top first:pl-4 last:pr-4';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const AVISOS = { creada: 'Orden guardada en borrador. Otro gerente debe aprobarla antes de enviarla al proveedor.', editada: 'Cambios guardados.' } as const;

/** RF-08 · Detalle de la OC con su ciclo de vida: aprobar (otro gerente), anular, cerrar saldo e imprimir. */
export function DetalleOrdenCompra({ id, aviso: avisoInicial }: { id: string; aviso: keyof typeof AVISOS | null }) {
  const { tienePermiso, usuarioId } = useSesion();
  const orden = useRecurso(UUID.test(id) ? `/compras/ordenes/${id}` : null, OcDetalle);
  const [aviso, setAviso] = useState<{ tono: 'exito' | 'peligro'; texto: string } | null>(avisoInicial ? { tono: 'exito', texto: AVISOS[avisoInicial] } : null);
  const [dialogo, setDialogo] = useState<'aprobar' | 'anular' | 'cerrar' | null>(null);
  const [motivo, setMotivo] = useState('');
  const [errorMotivo, setErrorMotivo] = useState<string | undefined>();

  useEffect(() => {
    if (avisoInicial) window.history.replaceState(null, '', window.location.pathname);
  }, [avisoInicial]);

  if (!UUID.test(id) || (orden.error && !orden.datos)) {
    return (
      <div className="mx-auto max-w-xl pt-10">
        <Card icono={<FileText size={20} strokeWidth={1.75} />} titulo="Orden de compra no encontrada" descripcion={orden.error ?? 'La dirección no corresponde a una orden de compra.'} />
      </div>
    );
  }
  const o = orden.datos;
  if (!o) return <Cargando mensaje="Cargando orden de compra…" />;

  const est = ESTADOS_OC[o.estado];
  const borrador = o.estado === 'BORRADOR';
  const abierta = o.estado === 'APROBADA' || o.estado === 'RECIBIDA_PARCIAL';
  const propia = o.creadaPorId === usuarioId;
  const recibioAlgo = Number(o.avancePct ?? 0) > 0 || o.lineasDetalle.some((l) => Number(l.cantidadRecibidaBase ?? 0) > 0);
  const puede = {
    editar: borrador && tienePermiso('compras:editar'),
    aprobar: borrador && tienePermiso('compras:aprobar') && !propia,
    anular: (borrador || (o.estado === 'APROBADA' && !recibioAlgo)) && tienePermiso('compras:anular'),
    cerrar: abierta && tienePermiso('compras:editar'),
  };
  const conCostos = o.total !== undefined;
  const enRevision = o.recepciones.find((r) => r.estado === 'PENDIENTE_APROBACION' || r.estado === 'EN_CONTEO');
  const puedeRecibir = abierta && !enRevision && tienePermiso('recepcion:crear');

  const ejecutar = async (accion: 'aprobar' | 'anular' | 'cerrar') => {
    if (accion !== 'aprobar') {
      const r = MotivoOc.safeParse({ motivo });
      if (!r.success) {
        setErrorMotivo(r.error.issues[0]?.message);
        throw new Error('Revise el motivo');
      }
    }
    try {
      await api(`/compras/ordenes/${o.id}/${accion}`, { metodo: 'POST', ...(accion !== 'aprobar' ? { cuerpo: { motivo } } : {}) });
    } catch (e) {
      throw new Error(erroresDeApi(e).general ?? 'No fue posible completar la acción');
    }
    setDialogo(null);
    setMotivo('');
    setAviso({
      tono: 'exito',
      texto:
        accion === 'aprobar'
          ? `${o.numero} aprobada: ya puede imprimirla o enviarla al proveedor. La bodega la verá para recibir a ciegas.`
          : accion === 'anular'
            ? `${o.numero} anulada.`
            : `Saldo de ${o.numero} cerrado: la bodega ya no lo espera.`,
    });
    await orden.recargar();
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Inventario y Compras', href: '/inventario' }, { titulo: 'Órdenes de compra', href: '/inventario/compras' }, { titulo: o.numero }]} />
      <header className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="font-mono text-sm font-semibold text-nh-primary-bright">{o.numero}</span>
            <Badge tono={est.tono}>{est.etiqueta}</Badge>
          </div>
          <h1 className="mt-0.5 text-xl font-semibold text-nh-strong">{o.proveedor.razonSocial}</h1>
          <p className="mt-0.5 font-mono text-[13px] text-nh-muted">NIT {o.proveedor.identificacion}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!o.ciega && o.estado !== 'ANULADA' && (
            <a href={`/imprimir/orden-compra/${o.id}`} target="_blank" rel="noopener" className="inline-flex">
              <Boton variante="secundario" icono={<Printer size={15} />} tabIndex={-1}>
                Imprimir
              </Boton>
            </a>
          )}
          {puede.editar && (
            <Link href={`/inventario/compras/${o.id}/editar`} className="inline-flex">
              <Boton variante="secundario" icono={<Pencil size={15} />} tabIndex={-1}>
                Editar
              </Boton>
            </Link>
          )}
          {puede.cerrar && (
            <Boton variante="secundario" icono={<Lock size={15} />} onClick={() => setDialogo('cerrar')}>
              Cerrar saldo
            </Boton>
          )}
          {puede.anular && (
            <Boton variante="peligro" icono={<Ban size={15} />} onClick={() => setDialogo('anular')}>
              Anular
            </Boton>
          )}
          {puede.aprobar && (
            <Boton icono={<CheckCircle2 size={15} />} onClick={() => setDialogo('aprobar')}>
              Aprobar
            </Boton>
          )}
          {puedeRecibir && (
            <Link href={`/inventario/compras/${o.id}/recibir`} className="inline-flex">
              <Boton icono={<PackageCheck size={15} />} tabIndex={-1}>
                Recibir mercancía
              </Boton>
            </Link>
          )}
        </div>
      </header>

      {aviso && (
        <Alerta tono={aviso.tono} icono={aviso.tono === 'exito' ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}>
          {aviso.texto}
        </Alerta>
      )}
      {borrador && propia && tienePermiso('compras:aprobar') && (
        <Alerta tono="info" icono={<ShieldCheck size={15} />}>
          Usted elaboró o editó esta orden: la debe aprobar otro gerente (segregación de funciones).
        </Alerta>
      )}
      {o.ciega && (
        <Alerta tono="info" icono={<EyeOff size={15} />}>
          Recepción ciega: estos son los ítems que llegarán. Al recibir, pulse «Recibir mercancía» y cuente o escanee lo que llegó.
        </Alerta>
      )}

      <dl className="grid gap-x-8 gap-y-3 text-[13px] sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <dt className="text-[11px] uppercase tracking-wider text-nh-muted">Recibe</dt>
          <dd className="text-nh-strong">
            {o.bodega.sucursal} · {o.bodega.nombre}
          </dd>
          <dd className="font-mono text-[12px] text-nh-muted">{o.bodega.codigo}</dd>
        </div>
        <div>
          <dt className="text-[11px] uppercase tracking-wider text-nh-muted">Fecha · entrega esperada</dt>
          <dd className="font-mono text-nh-strong">
            {fechaOc(o.fecha)} · {fechaOc(o.fechaEsperada)}
          </dd>
          {!o.ciega && <dd className="text-[12px] text-nh-muted">{o.proveedor.plazoDias > 0 ? `Crédito a ${o.proveedor.plazoDias} días` : 'De contado'}</dd>}
        </div>
        <div>
          <dt className="text-[11px] uppercase tracking-wider text-nh-muted">Elaboró</dt>
          <dd className="text-nh-strong">{o.creadaPor}</dd>
          <dd className="font-mono text-[12px] text-nh-muted">{formatoFechaHora(o.creadoEn)}</dd>
        </div>
        <div>
          <dt className="text-[11px] uppercase tracking-wider text-nh-muted">Aprobó</dt>
          <dd className="text-nh-strong">{o.aprobadaPor ?? '—'}</dd>
          {o.aprobadaEn && <dd className="font-mono text-[12px] text-nh-muted">{formatoFechaHora(o.aprobadaEn)}</dd>}
        </div>
      </dl>

      {enRevision && (
        <Alerta tono="info" icono={<PackageCheck size={15} />}>
          La recepción{' '}
          <Link href={`/inventario/recepciones/${enRevision.id}`} className="font-mono underline">
            {enRevision.numero}
          </Link>{' '}
          está en revisión gerencial: cuando se decida, se podrá recibir de nuevo.
        </Alerta>
      )}

      {o.recepciones.length > 0 && (
        <Card icono={<PackageCheck size={20} strokeWidth={1.75} />} titulo="Recepciones">
          <ul className="-mx-4 divide-y divide-nh-border border-y border-nh-border text-[12px]">
            {o.recepciones.map((r) => (
              <li key={r.id} className="flex items-center gap-3 px-4 py-2">
                <Link href={`/inventario/recepciones/${r.id}`} className="font-mono font-semibold text-nh-strong hover:underline">
                  {r.numero}
                </Link>
                <span className="flex-1 font-mono text-nh-muted">{formatoFechaHora(r.creadoEn)}</span>
                <Badge tono={ESTADOS_RECEPCION[r.estado].tono}>{ESTADOS_RECEPCION[r.estado].etiqueta}</Badge>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {o.observaciones && (
        <Card titulo="Observaciones">
          <p className="whitespace-pre-line text-[13px] text-nh-text">{o.observaciones}</p>
        </Card>
      )}

      <Card icono={<FileText size={20} strokeWidth={1.75} />} titulo={o.ciega ? 'Ítems por recibir' : 'Productos'} extra={!o.ciega && o.avancePct !== undefined ? <span className="font-mono text-[12px] text-nh-muted">Recibido {formatoCantidadInv(o.avancePct)} %</span> : undefined}>
        <div className="-mx-4 overflow-x-auto">
          <table className="w-full min-w-760px text-[12px] tabular-nums">
            <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
              <tr>
                <th scope="col" className={th}>Producto</th>
                <th scope="col" className={th}>Empaque</th>
                {!o.ciega && (
                  <>
                    <th scope="col" className={cn(th, 'text-right')}>Cantidad</th>
                    <th scope="col" className={cn(th, 'text-right')}>Recibido</th>
                  </>
                )}
                {conCostos && (
                  <>
                    <th scope="col" className={cn(th, 'text-right')}>Costo / empaque</th>
                    <th scope="col" className={cn(th, 'text-right')}>Desc.</th>
                    <th scope="col" className={cn(th, 'text-right')}>IVA</th>
                    <th scope="col" className={cn(th, 'text-right')}>Subtotal</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-nh-border">
              {o.lineasDetalle.map((l) => {
                const u = l.producto.unidadBase;
                const completa = Number(l.cantidadRecibidaBase ?? 0) >= Number(l.cantidadBase ?? Infinity);
                return (
                  <tr key={l.id} className="text-nh-text">
                    <td className={cn(td, 'max-w-[320px]')}>
                      <Link href={rutaProducto(l.producto.id)} className="font-mono font-semibold text-nh-strong hover:underline">
                        {l.producto.sku}
                      </Link>
                      <p className="truncate text-[11px] text-nh-muted">{l.producto.nombre}</p>
                      {l.producto.referenciaProveedor && <p className="font-mono text-[10px] text-nh-muted">Ref. proveedor {l.producto.referenciaProveedor}</p>}
                      {l.producto.controlaSerie && <p className="text-[10px] text-nh-warning">Exige número de serie al recibir</p>}
                    </td>
                    <td className={cn(td, 'whitespace-nowrap')}>
                      {l.presentacion.codigo}
                      {Number(l.presentacion.factor) !== 1 && (
                        <span className="text-nh-muted">
                          {' '}
                          × {formatoCantidad(l.presentacion.factor)} {u}
                        </span>
                      )}
                    </td>
                    {!o.ciega && (
                      <>
                        <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>
                          <span className="block font-semibold text-nh-strong">
                            {formatoCantidadInv(l.cantidad ?? 0)} {l.presentacion.codigo}
                          </span>
                          {Number(l.presentacion.factor) !== 1 && (
                            <span className="block text-[11px] text-nh-muted">
                              = {formatoCantidadInv(l.cantidadBase ?? 0)} {u}
                            </span>
                          )}
                        </td>
                        <td className={cn(td, 'whitespace-nowrap text-right font-mono', completa ? 'text-nh-success' : 'text-nh-muted')}>
                          {formatoCantidadInv(l.cantidadRecibidaBase ?? 0)} {u}
                        </td>
                      </>
                    )}
                    {conCostos && (
                      <>
                        <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>{formatoCosto(l.costoUnitario ?? 0)}</td>
                        <td className={cn(td, 'whitespace-nowrap text-right font-mono text-nh-muted')}>{Number(l.descuentoPct ?? 0) > 0 ? formatoPorcentaje(l.descuentoPct ?? 0) : '—'}</td>
                        <td className={cn(td, 'whitespace-nowrap text-right font-mono text-nh-muted')}>
                          {l.impuesto ? formatoPorcentaje(l.impuesto.tarifaPct) : 'Excl.'}
                        </td>
                        <td className={cn(td, 'whitespace-nowrap text-right font-mono font-semibold text-nh-strong')}>{formatoPesos(l.subtotal ?? 0)}</td>
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
            {conCostos && (
              <tfoot className="border-t border-nh-border">
                {[
                  ['Subtotal', o.subtotal],
                  ['IVA', o.impuestos],
                ].map(([t, v]) => (
                  <tr key={t}>
                    <td colSpan={7} className="px-2 pt-2 text-right text-nh-muted">{t}</td>
                    <td className="px-2 pt-2 pr-4 text-right font-mono text-nh-strong">{formatoPesos(v ?? '0')}</td>
                  </tr>
                ))}
                <tr>
                  <td colSpan={7} className="px-2 py-2 text-right font-semibold text-nh-strong">Total</td>
                  <td className="px-2 py-2 pr-4 text-right font-mono text-[14px] font-semibold text-nh-strong">{formatoPesos(o.total ?? '0')}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </Card>

      {dialogo === 'aprobar' && (
        <DialogoConfirmacion titulo={`Aprobar ${o.numero}`} textoConfirmar="Aprobar orden" onConfirmar={() => ejecutar('aprobar')} onCancelar={() => setDialogo(null)}>
          <p>
            Compromete la compra a <strong className="text-nh-strong">{o.proveedor.razonSocial}</strong> por <strong className="font-mono text-nh-strong">{o.total ? formatoPesos(o.total) : '—'}</strong>.
            Desde ahora la orden no se edita y la bodega {o.bodega.nombre} la verá para recibir.
          </p>
        </DialogoConfirmacion>
      )}
      {(dialogo === 'anular' || dialogo === 'cerrar') && (
        <DialogoConfirmacion
          titulo={dialogo === 'anular' ? `Anular ${o.numero}` : `Cerrar el saldo de ${o.numero}`}
          textoConfirmar={dialogo === 'anular' ? 'Anular orden' : 'Cerrar saldo'}
          peligroso
          onConfirmar={() => ejecutar(dialogo)}
          onCancelar={() => {
            setDialogo(null);
            setErrorMotivo(undefined);
          }}
        >
          <p>
            {dialogo === 'anular'
              ? 'La orden queda sin efecto y no podrá recibirse. Queda el motivo en la orden y en auditoría.'
              : 'Lo pendiente deja de esperarse en bodega (el proveedor no lo entregará). Lo ya recibido no cambia.'}
          </p>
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