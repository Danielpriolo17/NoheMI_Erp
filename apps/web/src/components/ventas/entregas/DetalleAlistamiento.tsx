'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Boxes, CheckCircle2, Hand, PackageX, Printer, Truck } from 'lucide-react';
import { type AlistamientoFinalizado, AlistamientoFinalizado as EsquemaCierre, OrdenAlistamientoDetalle } from '@nohemi/contracts';
import { Alerta, AreaTexto, Badge, Boton, Card, Dialogo, Kbd, cn } from '@nohemi/ui';
import { Migas } from '@/components/comun/Migas';
import { useAtajos } from '@/hooks/UseAtajos';
import { useRecurso } from '@/hooks/useRecurso';
import { api } from '@/lib/api';
import { etiquetaCombo } from '@/lib/atajos';
import { formatoCantidad, normalizarDecimal } from '@/lib/catalogo';
import { ESTADOS_ALISTAMIENTO, MODALIDADES, hace } from '@/lib/entregas';
import { erroresDeApi } from '@/lib/formularios';
import { formatoFechaHora } from '@/lib/inventario';

const th = 'px-2 py-2 font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-middle first:pl-4 last:pr-4';
const CANTIDAD = /^\d{1,10}(\.\d{1,4})?$/;

/**
 * RF-15 / CB-02 · Una orden de alistamiento: el bodeguero la toma, busca cada producto y registra
 * lo que llevó a la zona de entrega. Lo que no encontró queda como faltante: el producto se
 * bloquea para la venta, se ordena un conteo urgente y lo no entregado sigue en custodia.
 */
export function DetalleAlistamiento({ id }: { id: string }) {
  const orden = useRecurso(`/entregas/alistamiento/${id}`, OrdenAlistamientoDetalle);
  const [alistado, setAlistado] = useState<Record<string, string>>({});
  const [observaciones, setObservaciones] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enCurso, setEnCurso] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [cierre, setCierre] = useState<AlistamientoFinalizado | null>(null);
  const entradas = useRef<(HTMLInputElement | null)[]>([]);

  const o = orden.datos;
  const editable = o?.estado === 'EN_ALISTAMIENTO' && o.permisos.finalizar;

  // Al tomar la orden, todo arranca como encontrado: el bodeguero corrige lo que falte
  useEffect(() => {
    if (editable) setAlistado((a) => (Object.keys(a).length ? a : Object.fromEntries(o.lineasDetalle.map((l) => [l.id, l.cantidadBase]))));
  }, [editable, o]);

  const lineas = useMemo(
    () =>
      (o?.lineasDetalle ?? []).map((l) => {
        const texto = normalizarDecimal(alistado[l.id] ?? '');
        const valida = CANTIDAD.test(texto) && Number(texto) <= Number(l.cantidadBase);
        const faltante = valida ? Math.max(0, Number(l.cantidadBase) - Number(texto)) : 0;
        return { ...l, texto, valida, faltante };
      }),
    [o, alistado],
  );
  const invalidas = lineas.filter((l) => !l.valida);
  const conFaltante = lineas.filter((l) => l.valida && l.faltante > 0);

  const tomar = async () => {
    if (!o?.permisos.tomar) return;
    setEnCurso(true);
    setError(null);
    try {
      await api(`/entregas/alistamiento/${id}/tomar`, { metodo: 'POST' });
      await orden.recargar();
      setTimeout(() => entradas.current[0]?.focus(), 50);
    } catch (e) {
      setError(erroresDeApi(e).general ?? 'No fue posible tomar la orden');
      await orden.recargar();
    } finally {
      setEnCurso(false);
    }
  };

  const finalizar = async () => {
    if (!editable || invalidas.length) return;
    setEnCurso(true);
    setError(null);
    try {
      const r = await api(`/entregas/alistamiento/${id}/finalizar`, {
        metodo: 'POST',
        cuerpo: { lineas: lineas.map((l) => ({ lineaId: l.id, alistada: l.texto })), observaciones },
        esquema: EsquemaCierre,
      });
      setCierre(r);
      setConfirmar(false);
      await orden.recargar();
    } catch (e) {
      setError(erroresDeApi(e).general ?? 'No fue posible cerrar la orden');
      setConfirmar(false);
    } finally {
      setEnCurso(false);
    }
  };

  const pedirCierre = () => {
    if (!editable) return;
    if (invalidas.length) {
      setError(`Revise ${invalidas[0]?.sku}: la cantidad alistada no puede superar lo pedido`);
      return;
    }
    if (conFaltante.length) setConfirmar(true);
    else void finalizar();
  };

  useAtajos({ f9: () => (o?.estado === 'PENDIENTE' ? void tomar() : pedirCierre()) }, !confirmar);

  if (orden.error) {
    return (
      <div className="mx-auto max-w-xl pt-10">
        <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{orden.error}</Alerta>
      </div>
    );
  }
  if (!o) return null;
  const terminada = o.estado === 'ALISTADA' || o.estado === 'CON_FALTANTE';
  // El domicilio no lleva comprobante para el cliente: su QR va en el manifiesto de la ruta
  const domicilio = o.modalidad === 'DOMICILIO' && o.origen === 'VENTA';
  const salidaLista = o.salida?.estado === 'CARGADO' && !domicilio;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Ventas y POS', href: '/ventas' }, { titulo: 'Alistamiento', href: '/ventas/alistamiento' }, { titulo: o.numero }]} />
      <header className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold text-nh-strong">
            <span className="font-mono">{o.numero}</span>
            <Badge tono={ESTADOS_ALISTAMIENTO[o.estado].tono}>{ESTADOS_ALISTAMIENTO[o.estado].etiqueta}</Badge>
            <Badge tono={o.origen === 'VALE' ? 'alerta' : 'neutro'}>{o.origen === 'VALE' ? `Vale ${o.vale}` : MODALIDADES[o.modalidad]}</Badge>
          </h1>
          <p className="mt-1 text-[13px] text-nh-muted">
            {o.cliente} · factura <span className="font-mono">{o.factura.documento}</span> · {o.bodega.nombre}
          </p>
        </div>
        {o.estado === 'PENDIENTE' && o.permisos.tomar && (
          <Boton icono={<Hand size={15} />} cargando={enCurso} onClick={() => void tomar()}>
            Tomar orden <Kbd className="ml-1">{etiquetaCombo('f9')}</Kbd>
          </Boton>
        )}
        {salidaLista && (
          <a href={`/imprimir/salida/${o.salida?.id}`} target="_blank" rel="noreferrer" className="inline-flex">
            <Boton variante="secundario" icono={<Printer size={15} />} tabIndex={-1}>
              Comprobante {o.salida?.numero}
            </Boton>
          </a>
        )}
      </header>

      <dl className="grid gap-x-6 gap-y-2 rounded-md border border-nh-border bg-nh-surface px-4 py-3 text-[12px] sm:grid-cols-4">
        <div>
          <dt className="text-nh-muted">Creada</dt>
          <dd className="font-mono text-nh-strong">{formatoFechaHora(o.creadoEn)}</dd>
          {!terminada && <dd className="text-nh-muted">{hace(o.creadoEn)}</dd>}
        </div>
        <div>
          <dt className="text-nh-muted">Bodeguero</dt>
          <dd className="text-nh-strong">{o.asignadoA ?? 'Sin tomar'}</dd>
          {o.iniciadoEn && <dd className="font-mono text-nh-muted">{formatoFechaHora(o.iniciadoEn)}</dd>}
        </div>
        <div>
          <dt className="text-nh-muted">Terminada</dt>
          <dd className="font-mono text-nh-strong">{o.finalizadoEn ? formatoFechaHora(o.finalizadoEn) : '—'}</dd>
        </div>
        <div>
          <dt className="text-nh-muted">Salida</dt>
          <dd className="text-nh-strong">
            {o.salida ? (
              <span className="font-mono">
                {o.salida.numero}
                {domicilio && <span className="font-sans text-nh-muted"> · a domicilio</span>}
              </span>
            ) : (
              '—'
            )}
          </dd>
        </div>
      </dl>

      {error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{error}</Alerta>}
      {o.estado === 'EN_ALISTAMIENTO' && !o.permisos.finalizar && <Alerta tono="info">Esta orden la está alistando {o.asignadoA}.</Alerta>}
      {cierre && <ResultadoCierre cierre={cierre} />}

      <Card
        icono={<Boxes size={20} strokeWidth={1.75} />}
        titulo="Productos"
        descripcion={editable ? 'Escriba lo que llevó a la zona de entrega. Enter pasa al siguiente.' : `${o.lineas} ${o.lineas === 1 ? 'producto' : 'productos'}`}
      >
        <div className="-mx-4 overflow-x-auto">
          <table className="w-full min-w-720px text-left text-[12px] tabular-nums">
            <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
              <tr>
                <th scope="col" className={th}>Producto</th>
                <th scope="col" className={th}>Ubicación</th>
                <th scope="col" className={cn(th, 'text-right')}>Pedido</th>
                <th scope="col" className={cn(th, 'text-right')}>Alistado</th>
                <th scope="col" className={cn(th, 'text-right')}>Faltante</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-nh-border">
              {lineas.map((l, i) => (
                <tr key={l.id} className={cn('text-nh-text', editable && l.faltante > 0 && 'bg-nh-danger/0.06')}>
                  <td className={cn(td, 'max-w-[320px]')}>
                    <span className="block truncate font-medium text-nh-strong">{l.nombre}</span>
                    <span className="font-mono text-[11px] text-nh-muted">{l.sku}</span>
                  </td>
                  <td className={cn(td, 'font-mono text-[11px]')}>{l.ubicacion ?? <span className="text-nh-muted">—</span>}</td>
                  <td className={cn(td, 'whitespace-nowrap text-right font-mono text-nh-strong')}>
                    {formatoCantidad(l.cantidadBase)} <span className="text-nh-muted">{l.unidad}</span>
                  </td>
                  <td className={cn(td, 'text-right')}>
                    {editable ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          tabIndex={-1}
                          onClick={() => setAlistado((a) => ({ ...a, [l.id]: '0' }))}
                          className="rounded px-1.5 py-0.5 text-[11px] text-nh-muted hover:bg-white/5 hover:text-nh-danger"
                        >
                          No está
                        </button>
                        <input
                          ref={(el) => {
                            entradas.current[i] = el;
                          }}
                          aria-label={`Alistado de ${l.sku}`}
                          aria-invalid={!l.valida}
                          inputMode="decimal"
                          value={alistado[l.id] ?? ''}
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) => {
                            setError(null);
                            setAlistado((a) => ({ ...a, [l.id]: e.target.value }));
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              entradas.current[i + 1]?.focus();
                            }
                          }}
                          className={cn(
                            'h-8 w-24 rounded-md border bg-nh-canvas px-2 text-right font-mono text-[13px] text-nh-strong outline-none focus:ring-1',
                            l.valida ? 'border-nh-border focus:border-nh-primary-bright focus:ring-nh-primary-bright' : 'border-nh-danger focus:ring-nh-danger',
                          )}
                        />
                      </div>
                    ) : (
                      <span className="font-mono">{terminada ? formatoCantidad(l.alistadaBase) : '—'}</span>
                    )}
                  </td>
                  <td className={cn(td, 'text-right font-mono')}>
                    {editable ? (
                      l.faltante > 0 ? <span className="font-semibold text-nh-danger">{formatoCantidad(l.faltante)}</span> : <span className="text-nh-muted">0</span>
                    ) : terminada && Number(l.faltanteBase) > 0 ? (
                      <span className="font-semibold text-nh-danger">{formatoCantidad(l.faltanteBase)}</span>
                    ) : (
                      <span className="text-nh-muted">{terminada ? '0' : '—'}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {editable && (
          <div className="mt-4 space-y-3">
            {conFaltante.length > 0 && (
              <Alerta tono="alerta" icono={<PackageX size={15} />}>
                {conFaltante.length === 1 ? 'Un producto queda' : `${conFaltante.length} productos quedan`} con faltante: se bloquearán para la venta y se ordenará un conteo urgente. Lo
                no entregado sigue en custodia del cliente.
              </Alerta>
            )}
            <AreaTexto etiqueta="Observaciones" rows={2} value={observaciones} maxLength={250} placeholder="Ej.: entregado en la zona 2, empaque roto…" onChange={(e) => setObservaciones(e.target.value)} />
            <div className="flex justify-end">
              <Boton icono={<CheckCircle2 size={15} />} cargando={enCurso} disabled={invalidas.length > 0} onClick={pedirCierre}>
                Cerrar alistamiento <Kbd className="ml-1">{etiquetaCombo('f9')}</Kbd>
              </Boton>
            </div>
          </div>
        )}
        {!editable && o.observaciones && <p className="mt-3 text-[12px] text-nh-muted">Observaciones: {o.observaciones}</p>}
      </Card>

      {confirmar && (
        <Dialogo
          icono={<PackageX size={18} />}
          titulo="Cerrar con faltante"
          descripcion="Confirme que buscó en la ubicación y en la bodega. Estos productos se bloquean para la venta hasta que el conteo urgente los aclare."
          onCerrar={() => setConfirmar(false)}
          bloqueado={enCurso}
          pie={
            <>
              <Boton variante="secundario" onClick={() => setConfirmar(false)}>
                Seguir buscando
              </Boton>
              <Boton variante="peligro" data-autofocus cargando={enCurso} onClick={() => void finalizar()}>
                Cerrar con faltante
              </Boton>
            </>
          }
        >
          <ul className="space-y-1 text-[13px] tabular-nums">
            {conFaltante.map((l) => (
              <li key={l.id} className="flex justify-between gap-3">
                <span className="truncate">
                  <span className="font-mono text-nh-muted">{l.sku}</span> {l.nombre}
                </span>
                <span className="font-mono font-semibold text-nh-danger">
                  −{formatoCantidad(l.faltante)} {l.unidad}
                </span>
              </li>
            ))}
          </ul>
        </Dialogo>
      )}
    </div>
  );
}

function ResultadoCierre({ cierre }: { cierre: AlistamientoFinalizado }) {
  return (
    <div className="space-y-2">
      {cierre.salida && !cierre.esperaDespacho && (
        <Alerta tono="exito" icono={<CheckCircle2 size={15} />}>
          Mercancía en la zona de entrega. Imprima el comprobante{' '}
          <a href={`/imprimir/salida/${cierre.salida.id}`} target="_blank" rel="noreferrer" className="font-mono font-semibold underline">
            {cierre.salida.numero}
          </a>{' '}
          para que el cliente lo presente en portería.
        </Alerta>
      )}
      {cierre.esperaDespacho && cierre.salida && (
        <Alerta tono="info" icono={<Truck size={15} />}>
          Es un domicilio: la entrega <span className="font-mono font-semibold">{cierre.salida.numero}</span> queda lista para que logística la cargue en una ruta.
        </Alerta>
      )}
      {!cierre.salida && <Alerta tono="alerta">No se alistó nada: todo queda en custodia del cliente.</Alerta>}
      {!cierre.salida && !cierre.esperaDespacho && <Alerta tono="alerta">No se alistó nada: todo queda en custodia del cliente.</Alerta>}
      {cierre.faltantes.length > 0 && (
        <Alerta tono="alerta" icono={<PackageX size={15} />}>
          Faltante de {cierre.faltantes.map((f) => `${f.sku} (${formatoCantidad(f.faltante)})`).join(', ')}: bloqueado para la venta
          {cierre.conteo ? (
            <>
              {' '}
              y en el conteo urgente{' '}
              <Link href="/inventario/conteos" className="font-mono font-semibold underline">
                {cierre.conteo}
              </Link>
            </>
          ) : (
            ' (no se pudo ordenar el conteo: hágalo desde Inventario → Conteos)'
          )}
          .
        </Alerta>
      )}
    </div>
  );
}