'use client';

import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, ClipboardCheck, EyeOff, FileText, Minus, PackageCheck, Plus, ScanBarcode, Send, Trash2 } from 'lucide-react';
import { LecturaCodigo, NuevaRecepcion, type OcDetalle, RecepcionRegistrada } from '@nohemi/contracts';
import { Alerta, Badge, Boton, Campo, Card, IconButton, cn } from '@nohemi/ui';
import { SelectorProducto } from '@/components/catalogo/SelectorProducto';
import { DialogoConfirmacion } from '@/components/comun/DialogoConfirmacion';
import { Migas } from '@/components/comun/Migas';
import { EntradaSeries } from '@/components/inventario/EntradaSeries';
import { api, ErrorApi } from '@/lib/api';
import { formatoCantidad } from '@/lib/catalogo';
import { borrarBorrador, claveBorradorRecepcion, guardarBorrador, leerBorrador, normalizarNumero } from '@/lib/compras';
import { erroresDeApi, erroresPorCampo } from '@/lib/formularios';
import { formatoCantidadInv } from '@/lib/inventario';

interface ItemConteo {
  productoId: string;
  sku: string;
  nombre: string;
  unidadBase: string;
  decimales: number;
  controlaSerie: boolean;
  /** Empaque de la OC (para sumar de a un empaque al escanear o con el botón). */
  empaque: { codigo: string; factor: string } | null;
  enOc: boolean;
  contada: string;
  averiada: string;
  series: string[];
  observacion: string;
}

interface Borrador {
  factura: string;
  remision: string;
  flete: string;
  seguro: string;
  items: ItemConteo[];
}

const sumar = (a: string, b: number) => {
  const n = Number(normalizarNumero(a) || 0) + b;
  return String(Math.max(0, Math.round(n * 10000) / 10000));
};

/**
 * RF-08 · CB-07 barrera 1 · Conteo ciego: el bodeguero ve los ítems de la OC sin las cantidades
 * pedidas; escanea o digita lo que llegó, separa lo averiado y registra las series.
 */
export function FormRecepcion({ orden }: { orden: OcDetalle }) {
  const clave = claveBorradorRecepcion(orden.id);
  const [b, setB] = useState<Borrador>(() => {
    const guardado = leerBorrador<Borrador>(clave);
    const base: Borrador = {
      factura: '',
      remision: '',
      flete: '',
      seguro: '',
      items: orden.lineasDetalle.map((l) => ({
        productoId: l.producto.id,
        sku: l.producto.sku,
        nombre: l.producto.nombre,
        unidadBase: l.producto.unidadBase,
        decimales: l.producto.decimales,
        controlaSerie: l.producto.controlaSerie,
        empaque: Number(l.presentacion.factor) > 1 ? { codigo: l.presentacion.codigo, factor: l.presentacion.factor } : null,
        enOc: true,
        contada: '',
        averiada: '',
        series: [],
        observacion: '',
      })),
    };
    return guardado && guardado.items.some((i) => i.enOc) ? guardado : base;
  });
  const [codigo, setCodigo] = useState('');
  const [lectura, setLectura] = useState<{ tono: 'exito' | 'peligro'; texto: string } | null>(null);
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [confirmar, setConfirmar] = useState(false);
  const [resultado, setResultado] = useState<RecepcionRegistrada | null>(null);
  const escaner = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!resultado) guardarBorrador(clave, b);
  }, [b, clave, resultado]);

  const cambiarItem = (productoId: string, cambio: Partial<ItemConteo>) =>
    setB((x) => ({ ...x, items: x.items.map((i) => (i.productoId === productoId ? { ...i, ...cambio } : i)) }));

  const leerCodigo = async () => {
    const c = codigo.trim();
    if (!c) return;
    setCodigo('');
    try {
      const r = await api(`/catalogo/codigo/${encodeURIComponent(c)}`, { esquema: LecturaCodigo });
      const factor = Number(r.presentacion.factor);
      const item = b.items.find((i) => i.productoId === r.producto.id);
      if (item) {
        cambiarItem(item.productoId, { contada: sumar(item.contada, factor) });
      } else {
        setB((x) => ({
          ...x,
          items: [
            ...x.items,
            {
              productoId: r.producto.id,
              sku: r.producto.sku,
              nombre: r.producto.nombre,
              unidadBase: r.producto.unidadBase.codigo,
              decimales: r.producto.unidadBase.decimales,
              controlaSerie: r.producto.controlaSerie,
              empaque: factor > 1 ? { codigo: r.presentacion.unidad, factor: r.presentacion.factor } : null,
              enOc: false,
              contada: String(factor),
              averiada: '',
              series: [],
              observacion: '',
            },
          ],
        }));
      }
      setLectura({
        tono: item ? 'exito' : 'peligro',
        texto: `${r.producto.sku}: +${formatoCantidad(r.presentacion.factor)} ${item?.unidadBase ?? r.producto.unidadBase.codigo}${factor > 1 ? ` (1 ${r.presentacion.unidad})` : ''}${item ? '' : ' · no está en la orden de compra'}`,
      });
    } catch (e) {
      setLectura({ tono: 'peligro', texto: e instanceof ErrorApi && e.estado === 404 ? `Código ${c} no encontrado en el catálogo` : e instanceof Error ? e.message : 'No fue posible leer el código' });
    }
    escaner.current?.focus();
  };
  const alTeclear = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    void leerCodigo();
  };

  const datos = () =>
    NuevaRecepcion.safeParse({
      ordenCompraId: orden.id,
      facturaNumero: b.factura,
      remisionProveedor: b.remision,
      valorFlete: normalizarNumero(b.flete) || '0',
      valorSeguro: normalizarNumero(b.seguro) || '0',
      lineas: b.items
        .filter((i) => i.enOc || Number(normalizarNumero(i.contada) || 0) > 0)
        .map((i) => ({
          productoId: i.productoId,
          contadaBase: normalizarNumero(i.contada) || '0',
          averiadaBase: normalizarNumero(i.averiada) || '0',
          series: i.series,
          observacion: i.observacion,
        })),
    });

  const revisar = (e?: FormEvent) => {
    e?.preventDefault();
    setGeneral(null);
    const d = datos();
    if (!d.success) {
      setErrores(erroresPorCampo(d.error.issues));
      setGeneral('Revise los campos marcados.');
      return;
    }
    setErrores({});
    setConfirmar(true);
  };

  const enviar = async () => {
    const d = datos();
    if (!d.success) return;
    try {
      const r = await api('/compras/recepciones', { metodo: 'POST', cuerpo: d.data, esquema: RecepcionRegistrada });
      borrarBorrador(clave);
      setResultado(r);
      setConfirmar(false);
    } catch (err) {
      const r = erroresDeApi(err);
      setErrores(r.campos);
      throw new Error(r.general ?? 'Revise los campos marcados.');
    }
  };

  const lineasEnviadas = b.items.filter((i) => i.enOc || Number(normalizarNumero(i.contada) || 0) > 0);
  const errLinea = (productoId: string, c: string) => {
    const i = lineasEnviadas.findIndex((x) => x.productoId === productoId);
    return i < 0 ? undefined : errores[`lineas.${i}.${c}`];
  };
  const contados = b.items.filter((i) => Number(normalizarNumero(i.contada) || 0) > 0).length;

  if (resultado) {
    const aprobada = resultado.estado === 'APROBADA';
    return (
      <div className="mx-auto max-w-2xl space-y-5 pt-6">
        <Card
          icono={aprobada ? <CheckCircle2 size={20} strokeWidth={1.75} /> : <ClipboardCheck size={20} strokeWidth={1.75} />}
          titulo={`Recepción ${resultado.numero} registrada`}
          descripcion={
            aprobada
              ? 'El conteo coincide con la orden de compra: la mercancía ya entró al inventario y la factura quedó causada en Cuentas por Pagar.'
              : `Quedó en revisión gerencial por ${resultado.revision.map((x) => (x === 'DIFERENCIAS' ? 'diferencias con la orden de compra' : 'flete o seguro por validar')).join(' y ')}. La mercancía entra al inventario cuando un gerente apruebe el acta.`
          }
        >
          <div className="flex flex-wrap gap-2">
            <Link href={`/inventario/recepciones/${resultado.id}`} className="inline-flex">
              <Boton icono={<FileText size={15} />} tabIndex={-1}>
                Ver recepción
              </Boton>
            </Link>
            <a href={`/imprimir/recepcion/${resultado.id}`} target="_blank" rel="noopener" className="inline-flex">
              <Boton variante="secundario" tabIndex={-1}>
                Imprimir constancia
              </Boton>
            </a>
            <Link href="/inventario/compras" className="inline-flex">
              <Boton variante="fantasma" tabIndex={-1}>
                Volver a órdenes
              </Boton>
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Migas
        items={[
          { titulo: 'Inicio', href: '/' },
          { titulo: 'Inventario y Compras', href: '/inventario' },
          { titulo: 'Órdenes de compra', href: '/inventario/compras' },
          { titulo: orden.numero, href: `/inventario/compras/${orden.id}` },
          { titulo: 'Recibir' },
        ]}
      />
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold text-nh-strong">Recibir mercancía · {orden.numero}</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">
            {orden.proveedor.razonSocial} → {orden.bodega.nombre} ({orden.bodega.codigo})
          </p>
        </div>
        <Boton type="submit" form="form-recepcion" icono={<Send size={15} />} disabled={contados === 0}>
          Registrar conteo
        </Boton>
      </header>

      <Alerta tono="info" icono={<EyeOff size={15} />}>
        Recepción ciega: cuente y escanee todo lo que llegó. El sistema lo compara con lo pedido; si hay diferencias, un gerente revisará el acta. El conteo se guarda en este navegador mientras lo
        termina.
      </Alerta>
      {general && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{general}</Alerta>}

      <form id="form-recepcion" onSubmit={revisar} noValidate className="space-y-5">
        <Card icono={<FileText size={20} strokeWidth={1.75} />} titulo="Documentos del proveedor" descripcion="Tal como vienen en la factura que acompaña la mercancía.">
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <Campo
              etiqueta="Número de factura"
              value={b.factura}
              error={errores.facturaNumero}
              autoComplete="off"
              onChange={(e) => setB((x) => ({ ...x, factura: e.target.value.toUpperCase() }))}
              className="[&_input]:font-mono"
            />
            <Campo
              etiqueta="Remisión (opcional)"
              value={b.remision}
              error={errores.remisionProveedor}
              autoComplete="off"
              onChange={(e) => setB((x) => ({ ...x, remision: e.target.value }))}
              className="[&_input]:font-mono"
            />
            <Campo
              etiqueta="Flete facturado"
              inputMode="decimal"
              placeholder="0"
              value={b.flete}
              error={errores.valorFlete}
              ayuda="Si lo registra, la recepción pasa a aprobación."
              onChange={(e) => setB((x) => ({ ...x, flete: e.target.value }))}
              className="[&_input]:font-mono"
            />
            <Campo
              etiqueta="Seguro facturado"
              inputMode="decimal"
              placeholder="0"
              value={b.seguro}
              error={errores.valorSeguro}
              onChange={(e) => setB((x) => ({ ...x, seguro: e.target.value }))}
              className="[&_input]:font-mono"
            />
          </div>
        </Card>

        <Card icono={<PackageCheck size={20} strokeWidth={1.75} />} titulo="Conteo" extra={<span className="font-mono text-[12px] text-nh-muted">{contados} / {b.items.length} contados</span>}>
          <div className="space-y-4">
            <div>
              <label htmlFor="escaner-recepcion" className="mb-1.5 block text-[12px] font-medium text-nh-text">
                Escanear código de barras
              </label>
              <div className="relative">
                <ScanBarcode size={16} className="pointer-events-none absolute inset-y-0 left-3 my-auto text-nh-muted" aria-hidden />
                <input
                  id="escaner-recepcion"
                  ref={escaner}
                  autoFocus
                  value={codigo}
                  onChange={(e) => setCodigo(e.target.value)}
                  onKeyDown={alTeclear}
                  placeholder="Cada lectura suma una unidad o un empaque completo…"
                  autoComplete="off"
                  spellCheck={false}
                  className="h-11 w-full rounded-md border border-nh-border bg-nh-canvas pl-9 pr-3 font-mono text-sm text-nh-strong outline-none placeholder:font-sans placeholder:text-nh-muted/70 focus:border-nh-primary-bright focus:ring-1 focus:ring-nh-primary-bright"
                />
              </div>
              {lectura && (
                <p role="status" className={cn('mt-1 text-[12px]', lectura.tono === 'exito' ? 'text-nh-success' : 'text-nh-warning')}>
                  {lectura.texto}
                </p>
              )}
            </div>

            <ul className="-mx-4 divide-y divide-nh-border border-y border-nh-border">
              {b.items.map((i) => {
                const buenas = Number(normalizarNumero(i.contada) || 0) - Number(normalizarNumero(i.averiada) || 0);
                return (
                  <li key={i.productoId} className={cn('grid gap-3 px-4 py-3 lg:grid-cols-[minmax(0,1fr)_auto]', !i.enOc && 'bg-nh-warning/5')}>
                    <div className="min-w-0 space-y-1">
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[13px] font-semibold text-nh-strong">{i.sku}</span>
                        {!i.enOc && <Badge tono="alerta">No está en la OC</Badge>}
                        {i.controlaSerie && <Badge tono="primario">Con serie</Badge>}
                      </p>
                      <p className="truncate text-[12px] text-nh-muted">{i.nombre}</p>
                      {i.empaque && (
                        <p className="text-[11px] text-nh-muted">
                          Se compra por {i.empaque.codigo} de {formatoCantidad(i.empaque.factor)} {i.unidadBase}
                        </p>
                      )}
                      {errLinea(i.productoId, 'productoId') && <p className="text-[11px] text-nh-danger">{errLinea(i.productoId, 'productoId')}</p>}
                    </div>
                    <div className="flex flex-wrap items-start gap-3">
                      <div>
                        <label htmlFor={`contada-${i.productoId}`} className="mb-1 block text-[11px] text-nh-muted">
                          Contadas ({i.unidadBase})
                        </label>
                        <div className="flex items-center gap-1">
                          <IconButton etiqueta={`Restar uno a ${i.sku}`} onClick={() => cambiarItem(i.productoId, { contada: sumar(i.contada, -1) })} className="text-nh-muted hover:bg-white/5">
                            <Minus size={14} />
                          </IconButton>
                          <input
                            id={`contada-${i.productoId}`}
                            inputMode="decimal"
                            value={i.contada}
                            placeholder="0"
                            aria-invalid={Boolean(errLinea(i.productoId, 'contadaBase'))}
                            onChange={(e) => cambiarItem(i.productoId, { contada: e.target.value })}
                            className={cn(
                              'h-9 w-28 rounded border bg-nh-canvas px-2 text-right font-mono text-[13px] text-nh-strong outline-none focus:border-nh-primary-bright',
                              errLinea(i.productoId, 'contadaBase') ? 'border-nh-danger' : 'border-nh-border',
                            )}
                          />
                          <IconButton etiqueta={`Sumar uno a ${i.sku}`} onClick={() => cambiarItem(i.productoId, { contada: sumar(i.contada, 1) })} className="text-nh-muted hover:bg-white/5">
                            <Plus size={14} />
                          </IconButton>
                          {i.empaque && (
                            <Boton variante="secundario" onClick={() => cambiarItem(i.productoId, { contada: sumar(i.contada, Number(i.empaque?.factor)) })} className="h-9 px-2 text-[12px]">
                              +1 {i.empaque.codigo}
                            </Boton>
                          )}
                        </div>
                        {errLinea(i.productoId, 'contadaBase') && <p className="mt-0.5 text-[11px] text-nh-danger">{errLinea(i.productoId, 'contadaBase')}</p>}
                      </div>
                      <div>
                        <label htmlFor={`averiada-${i.productoId}`} className="mb-1 block text-[11px] text-nh-muted">
                          Averiadas
                        </label>
                        <input
                          id={`averiada-${i.productoId}`}
                          inputMode="decimal"
                          value={i.averiada}
                          placeholder="0"
                          onChange={(e) => cambiarItem(i.productoId, { averiada: e.target.value })}
                          className="h-9 w-24 rounded border border-nh-border bg-nh-canvas px-2 text-right font-mono text-[13px] text-nh-strong outline-none focus:border-nh-primary-bright"
                        />
                        {errLinea(i.productoId, 'averiadaBase') && <p className="mt-0.5 text-[11px] text-nh-danger">{errLinea(i.productoId, 'averiadaBase')}</p>}
                      </div>
                      {!i.enOc && (
                        <IconButton
                          etiqueta={`Quitar ${i.sku}`}
                          onClick={() => setB((x) => ({ ...x, items: x.items.filter((y) => y.productoId !== i.productoId) }))}
                          className="mt-5 text-nh-muted hover:bg-white/5 hover:text-nh-danger"
                        >
                          <Trash2 size={14} />
                        </IconButton>
                      )}
                    </div>
                    {(i.controlaSerie || Number(normalizarNumero(i.averiada) || 0) > 0) && (
                      <div className="grid gap-3 lg:col-span-2 lg:grid-cols-2">
                        {i.controlaSerie && (
                          <EntradaSeries
                            etiqueta={`Series de ${i.sku} (unidades en buen estado)`}
                            series={i.series}
                            esperadas={buenas > 0 ? buenas : 0}
                            onCambiar={(series) => cambiarItem(i.productoId, { series })}
                          />
                        )}
                        {Number(normalizarNumero(i.averiada) || 0) > 0 && (
                          <Campo
                            etiqueta="Qué daño tiene (opcional)"
                            value={i.observacion}
                            maxLength={200}
                            placeholder="Ej.: caja mojada, rollo aplastado"
                            onChange={(e) => cambiarItem(i.productoId, { observacion: e.target.value })}
                          />
                        )}
                      </div>
                    )}
                    {errLinea(i.productoId, 'series') && <p className="text-[11px] text-nh-danger lg:col-span-2">{errLinea(i.productoId, 'series')}</p>}
                  </li>
                );
              })}
            </ul>

            <SelectorProducto
              etiqueta="¿Llegó algo que no está en la lista?"
              placeholder="Busque el producto para agregarlo…"
              excluir={new Set(b.items.map((i) => i.productoId))}
              bloqueo={(p) => (p.esKit ? 'Es un kit' : p.estado !== 'ACTIVO' ? 'No activo' : null)}
              onElegir={(p) =>
                setB((x) => ({
                  ...x,
                  items: [
                    ...x.items,
                    {
                      productoId: p.id,
                      sku: p.sku,
                      nombre: p.nombre,
                      unidadBase: p.unidadBase.codigo,
                      decimales: p.unidadBase.decimales,
                      controlaSerie: p.controlaSerie,
                      empaque: null,
                      enOc: false,
                      contada: '',
                      averiada: '',
                      series: [],
                      observacion: '',
                    },
                  ],
                }))
              }
            />
          </div>
        </Card>
      </form>

      {confirmar && (
        <DialogoConfirmacion titulo="Registrar el conteo" textoConfirmar="Registrar" onConfirmar={enviar} onCancelar={() => setConfirmar(false)}>
          <p>
            Se registran <strong className="text-nh-strong">{contados}</strong> producto{contados === 1 ? '' : 's'} contado{contados === 1 ? '' : 's'} con la factura{' '}
            <strong className="font-mono text-nh-strong">{b.factura.trim().toUpperCase()}</strong>. Después no se puede modificar: si algo quedó mal contado, el gerente rechazará la recepción y
            usted la registrará de nuevo.
          </p>
          {b.items.some((i) => i.enOc && !Number(normalizarNumero(i.contada) || 0)) && (
            <p className="mt-2 text-nh-warning">Hay ítems de la orden sin contar: quedarán como faltantes.</p>
          )}
          {lineasEnviadas.length > 0 && <p className="mt-2 text-[12px] text-nh-muted">Total contado: {formatoCantidadInv(lineasEnviadas.reduce((t, i) => t + Number(normalizarNumero(i.contada) || 0), 0))} unidades base.</p>}
        </DialogoConfirmacion>
      )}
    </div>
  );
}