'use client';

import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, FileText, Info, Package, Save, Trash2, Truck } from 'lucide-react';
import {
  DatosOrdenCompra, IdOcCreada, LineasSugeridas, type LineaSugerida, ListaBodegas, ListaProveedores, MAX_LINEAS_OC, type OcDetalle,
} from '@nohemi/contracts';
import { Alerta, AreaTexto, Boton, Campo, Card, IconButton, Kbd, Selector, cn } from '@nohemi/ui';
import { SelectorProducto } from '@/components/catalogo/SelectorProducto';
import { Migas } from '@/components/comun/Migas';
import { useAtajos } from '@/hooks/UseAtajos';
import { useRecurso } from '@/hooks/useRecurso';
import { api } from '@/lib/api';
import { etiquetaCombo } from '@/lib/atajos';
import { formatoCantidad, formatoPorcentaje } from '@/lib/catalogo';
import { normalizarNumero, tomarOcDesdeSugerencias, valorarLineaOc } from '@/lib/compras';
import { formatoPesos } from '@/lib/formato';
import { erroresDeApi, erroresPorCampo } from '@/lib/formularios';
import { formatoCantidadInv } from '@/lib/inventario';

interface LineaForm {
  sugerida: LineaSugerida;
  presentacionId: string;
  cantidad: string;
  costo: string;
  descuento: string;
  /** El usuario cambió el costo o el descuento: no se recalculan al cambiar de proveedor. */
  costoEditado: boolean;
  descuentoEditado: boolean;
}

const th = 'px-2 py-2 text-left font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-1.5 align-top first:pl-4 last:pr-4';
const decimal = normalizarNumero;
/** Costo por empaque = costo por unidad base × factor, a 2 decimales. */
const costoEmpaque = (base: string | undefined, factor: string) => {
  const n = Number(base ?? 0) * Number(factor);
  return n > 0 ? String(Math.round(n * 100) / 100) : '';
};
const factorDe = (l: LineaForm) => l.sugerida.presentaciones.find((p) => p.id === l.presentacionId)?.factor ?? '1';
const ORIGEN: Record<string, string> = {
  PROVEEDOR: 'último costo de este proveedor',
  ULTIMA_COMPRA: 'último costo de compra',
  CPP: 'costo promedio',
  SIN_COSTO: 'sin costo previo',
};

/** RF-08 · Elaboración y edición de la orden de compra (solo en borrador). */
export function FormOrdenCompra({ orden }: { orden?: OcDetalle }) {
  const router = useRouter();
  const nuevo = !orden;
  const proveedores = useRecurso('/compras/proveedores?estado=ACTIVO', ListaProveedores);
  const bodegas = useRecurso('/inventario/bodegas', ListaBodegas);
  const [proveedorId, setProveedorId] = useState(orden?.proveedor.id ?? '');
  const [bodegaId, setBodegaId] = useState(orden?.bodega.id ?? '');
  const [fechaEsperada, setFechaEsperada] = useState(orden?.fechaEsperada ?? '');
  const [observaciones, setObservaciones] = useState(orden?.observaciones ?? '');
  const [lineas, setLineas] = useState<LineaForm[]>([]);
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const iniciado = useRef(false);

  const receptoras = (bodegas.datos ?? []).filter((b) => b.permiteRecepcion && !b.esVirtual);
  const proveedor = proveedores.datos?.elementos.find((p) => p.id === proveedorId);
  const descuentoPactado = proveedor?.descuentoPactadoPct ?? '0';

  const consultar = (ids: readonly string[], prov: string) =>
    api(`/compras/lineas-sugeridas?${new URLSearchParams({ productoIds: ids.join(','), ...(prov ? { proveedorId: prov } : {}) }).toString()}`, { esquema: LineasSugeridas });

  // Carga inicial: la OC en edición o lo que llegó desde el tablero de sugerencias
  useEffect(() => {
    if (iniciado.current || !bodegas.datos) return;
    iniciado.current = true;
    if (orden) {
      void consultar(
        orden.lineasDetalle.map((l) => l.producto.id),
        orden.proveedor.id,
      ).then((sug) => {
        const porId = new Map(sug.map((x) => [x.producto.id, x]));
        setLineas(
          orden.lineasDetalle.flatMap((l) => {
            const s = porId.get(l.producto.id);
            if (!s) return [];
            // Conserva el empaque de la OC aunque hoy ya no sea de compra (el servidor lo validará)
            const presentaciones = s.presentaciones.some((p) => p.id === l.presentacion.id) ? s.presentaciones : [l.presentacion, ...s.presentaciones];
            return [
              {
                sugerida: { ...s, presentaciones },
                presentacionId: l.presentacion.id,
                cantidad: l.cantidad ?? '',
                costo: l.costoUnitario ?? '',
                descuento: l.descuentoPct ?? '0',
                costoEditado: true,
                descuentoEditado: true,
              },
            ];
          }),
        );
      });
      return;
    }
    const desde = tomarOcDesdeSugerencias();
    if (!desde) return;
    const origen = bodegas.datos.find((b) => b.id === desde.bodegaId);
    const destino = origen?.permiteRecepcion ? origen : bodegas.datos.find((b) => b.permiteRecepcion && !b.esVirtual && b.sucursalId === origen?.sucursalId);
    if (destino) setBodegaId(destino.id);
    void consultar(
      desde.items.map((i) => i.productoId),
      '',
    ).then((sug) => {
      const sinEmpaque: string[] = [];
      const nuevas = desde.items.flatMap((item) => {
        const s = sug.find((x) => x.producto.id === item.productoId);
        if (!s) return [];
        const pres = s.presentaciones.find((p) => p.codigo === item.empaque) ?? s.presentaciones[0];
        if (!pres) {
          sinEmpaque.push(s.producto.sku);
          return [];
        }
        return [
          {
            sugerida: s,
            presentacionId: pres.id,
            cantidad: String(Math.ceil(Number(item.cantidadBase) / Number(pres.factor))),
            costo: costoEmpaque(s.costoBase, pres.factor),
            descuento: '0',
            costoEditado: false,
            descuentoEditado: false,
          },
        ];
      });
      setLineas(nuevas);
      setAviso(
        `Se cargaron ${nuevas.length} producto${nuevas.length === 1 ? '' : 's'} desde las sugerencias de compra${destino && origen && destino.id !== origen.id ? `, a recibir en ${destino.nombre} (${destino.codigo})` : ''}. Elija el proveedor para traer sus costos y descuento.` +
          (sinEmpaque.length ? ` Sin empaque de compra habilitado: ${sinEmpaque.join(', ')}.` : ''),
      );
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bodegas.datos]);

  // Bodega receptora por defecto
  useEffect(() => {
    if (!bodegaId && receptoras.length === 1) setBodegaId(receptoras[0]?.id ?? '');
  }, [bodegaId, receptoras]);

  // Al cambiar de proveedor, los costos y descuentos no tocados se recalculan con sus condiciones
  const proveedorAnterior = useRef(orden?.proveedor.id ?? '');
  useEffect(() => {
    if (!proveedorId || proveedorId === proveedorAnterior.current || !proveedores.datos) return;
    proveedorAnterior.current = proveedorId;
    const pendientes = lineas.filter((l) => !l.costoEditado || !l.descuentoEditado);
    if (pendientes.length === 0) return;
    void consultar(
      pendientes.map((l) => l.sugerida.producto.id),
      proveedorId,
    ).then((sug) => {
      const porId = new Map(sug.map((x) => [x.producto.id, x]));
      setLineas((ls) =>
        ls.map((l) => {
          const s = porId.get(l.sugerida.producto.id);
          if (!s) return l;
          const sugerida = { ...l.sugerida, costoBase: s.costoBase, origenCosto: s.origenCosto, referenciaProveedor: s.referenciaProveedor };
          return {
            ...l,
            sugerida,
            costo: l.costoEditado ? l.costo : costoEmpaque(s.costoBase, factorDe(l)),
            descuento: l.descuentoEditado ? l.descuento : descuentoPactado,
          };
        }),
      );
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proveedorId, proveedores.datos]);

  const agregar = async (productoId: string) => {
    setGeneral(null);
    if (lineas.length >= MAX_LINEAS_OC) return setGeneral(`Máximo ${MAX_LINEAS_OC} productos por orden`);
    try {
      const [s] = await consultar([productoId], proveedorId);
      if (!s) return;
      const pres = s.presentaciones[0];
      if (!pres) {
        setGeneral(`${s.producto.sku} no tiene un empaque habilitado para compras: actívelo en la ficha del producto.`);
        return;
      }
      const indice = lineas.length;
      setLineas((ls) => [
        ...ls,
        {
          sugerida: s,
          presentacionId: pres.id,
          cantidad: '',
          costo: costoEmpaque(s.costoBase, pres.factor),
          descuento: descuentoPactado,
          costoEditado: false,
          descuentoEditado: false,
        },
      ]);
      window.setTimeout(() => document.getElementById(`oc-cantidad-${indice}`)?.focus(), 50);
    } catch (e) {
      setGeneral(e instanceof Error ? e.message : 'No fue posible cargar el producto');
    }
  };

  const cambiarLinea = (i: number, cambio: Partial<LineaForm>) => setLineas((ls) => ls.map((l, j) => (j === i ? { ...l, ...cambio } : l)));
  const cambiarEmpaque = (i: number, presentacionId: string) =>
    setLineas((ls) =>
      ls.map((l, j) => {
        if (j !== i) return l;
        const factor = l.sugerida.presentaciones.find((p) => p.id === presentacionId)?.factor ?? '1';
        // El costo es por empaque: se lleva al nuevo empaque a partir del costo por unidad base
        const porBase = Number(decimal(l.costo) || 0) / Number(factorDe(l));
        return { ...l, presentacionId, costo: porBase > 0 ? String(Math.round(porBase * Number(factor) * 100) / 100) : l.costo };
      }),
    );

  const totales = useMemo(() => {
    let subtotal = 0;
    let impuestos = 0;
    for (const l of lineas) {
      const v = valorarLineaOc(decimal(l.cantidad), decimal(l.costo), decimal(l.descuento), l.sugerida.impuesto?.tarifaPct ?? null);
      subtotal += v.subtotal;
      impuestos += v.impuesto;
    }
    return { subtotal, impuestos, total: subtotal + impuestos };
  }, [lineas]);

  const guardar = async (e?: FormEvent) => {
    e?.preventDefault();
    if (enviando) return;
    setGeneral(null);
    const datos = DatosOrdenCompra.safeParse({
      proveedorId,
      bodegaId,
      fechaEsperada: fechaEsperada || null,
      observaciones,
      lineas: lineas.map((l) => ({
        productoId: l.sugerida.producto.id,
        presentacionId: l.presentacionId,
        cantidad: decimal(l.cantidad),
        costoUnitario: decimal(l.costo),
        descuentoPct: decimal(l.descuento) || '0',
      })),
    });
    if (!datos.success) {
      setErrores(erroresPorCampo(datos.error.issues));
      setGeneral('Revise los campos marcados.');
      return;
    }
    setErrores({});
    setEnviando(true);
    try {
      if (nuevo) {
        const r = await api('/compras/ordenes', { metodo: 'POST', cuerpo: datos.data, esquema: IdOcCreada });
        router.push(`/inventario/compras/${r.id}?creada=1`);
      } else {
        await api(`/compras/ordenes/${orden.id}`, { metodo: 'PUT', cuerpo: datos.data });
        router.push(`/inventario/compras/${orden.id}?editada=1`);
      }
      return;
    } catch (err) {
      const r = erroresDeApi(err);
      setErrores(r.campos);
      setGeneral(r.general ?? 'Revise los campos marcados.');
    }
    setEnviando(false);
  };

  useAtajos({ 'ctrl+s': () => void guardar() });
  const errLinea = (i: number, c: string) => errores[`lineas.${i}.${c}`];

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <Migas
        items={[
          { titulo: 'Inicio', href: '/' },
          { titulo: 'Inventario y Compras', href: '/inventario' },
          { titulo: 'Órdenes de compra', href: '/inventario/compras' },
          { titulo: nuevo ? 'Nueva' : orden.numero },
        ]}
      />
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold text-nh-strong">{nuevo ? 'Nueva orden de compra' : `Editar ${orden.numero}`}</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">Queda en borrador. La aprueba otro gerente; quien la elabora o la edita no puede aprobarla.</p>
        </div>
        <Boton type="submit" form="form-oc" icono={<Save size={15} />} cargando={enviando} disabled={lineas.length === 0}>
          Guardar borrador
          <Kbd className="ml-1 hidden border-white/30 bg-white/10 text-white sm:inline-flex">{etiquetaCombo('ctrl+s')}</Kbd>
        </Boton>
      </header>

      {aviso && <Alerta tono="info" icono={<Info size={15} />}>{aviso}</Alerta>}
      {general && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{general}</Alerta>}

      <form id="form-oc" onSubmit={(e) => void guardar(e)} noValidate className="space-y-5">
        <Card icono={<Truck size={20} strokeWidth={1.75} />} titulo="Proveedor y entrega">
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <Selector
              etiqueta="Proveedor"
              vacia="Seleccione…"
              opciones={(proveedores.datos?.elementos ?? []).map((p) => ({ valor: p.id, etiqueta: `${p.razonSocial} · ${p.identificacion}` }))}
              value={proveedorId}
              error={errores.proveedorId}
              ayuda={
                proveedor
                  ? `${proveedor.plazoDias > 0 ? `Crédito ${proveedor.plazoDias} d` : 'De contado'} · entrega en ${proveedor.tiempoEntregaDias} d${Number(proveedor.descuentoPactadoPct) > 0 ? ` · descuento ${formatoPorcentaje(proveedor.descuentoPactadoPct)}` : ''}`
                  : (proveedores.datos?.elementos.length === 0 ? 'No hay proveedores activos.' : undefined)
              }
              onChange={(e) => setProveedorId(e.target.value)}
              className="xl:col-span-2"
            />
            <Selector
              etiqueta="Bodega que recibe"
              vacia="Seleccione…"
              opciones={receptoras.map((b) => ({ valor: b.id, etiqueta: `${b.sucursal} · ${b.nombre} (${b.codigo})` }))}
              value={bodegaId}
              error={errores.bodegaId}
              ayuda={receptoras.length === 0 && bodegas.datos ? 'Ninguna bodega está habilitada para recibir compras.' : undefined}
              onChange={(e) => setBodegaId(e.target.value)}
            />
            <Campo
              etiqueta="Entrega esperada"
              type="date"
              value={fechaEsperada}
              error={errores.fechaEsperada}
              ayuda={!fechaEsperada && proveedor && proveedor.tiempoEntregaDias > 0 ? `Vacía: hoy + ${proveedor.tiempoEntregaDias} días` : undefined}
              onChange={(e) => setFechaEsperada(e.target.value)}
              className="[&_input]:font-mono"
            />
            <AreaTexto
              etiqueta="Observaciones para el proveedor (opcional)"
              rows={2}
              maxLength={500}
              value={observaciones}
              error={errores.observaciones}
              placeholder="Ej.: entregar en el muelle 2, de 7 a 11 a. m."
              onChange={(e) => setObservaciones(e.target.value)}
              className="md:col-span-2 xl:col-span-4"
            />
          </div>
        </Card>

        <Card
          icono={<Package size={20} strokeWidth={1.75} />}
          titulo="Productos"
          descripcion="Cantidad y costo por empaque de compra, antes de IVA. El costo de partida es el último de este proveedor, si no el último de compra o el costo promedio."
          extra={<span className="font-mono text-[12px] text-nh-muted">{lineas.length} / {MAX_LINEAS_OC}</span>}
        >
          <div className="space-y-4">
            <SelectorProducto
              etiqueta="Agregar producto"
              placeholder={proveedorId ? 'Escanee o busque por SKU o nombre…' : 'Elija primero el proveedor'}
              disabled={!proveedorId}
              excluir={new Set(lineas.map((l) => l.sugerida.producto.id))}
              bloqueo={(p) => (p.esKit ? 'Es un kit' : p.estado !== 'ACTIVO' ? 'No activo' : null)}
              onElegir={(p) => void agregar(p.id)}
            />
            {errores.lineas && <p className="text-[12px] text-nh-danger">{errores.lineas}</p>}
            {lineas.length > 0 && (
              <div className="-mx-4 overflow-x-auto">
                <table className="w-full min-w-1040px text-[12px] tabular-nums">
                  <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                    <tr>
                      <th scope="col" className={th}>Producto</th>
                      <th scope="col" className={cn(th, 'w-40')}>Empaque</th>
                      <th scope="col" className={cn(th, 'w-28')}>Cantidad</th>
                      <th scope="col" className={cn(th, 'w-36')}>Costo / empaque</th>
                      <th scope="col" className={cn(th, 'w-24')}>Desc. %</th>
                      <th scope="col" className={cn(th, 'text-right')}>IVA</th>
                      <th scope="col" className={cn(th, 'text-right')}>Subtotal</th>
                      <th scope="col" className={th}><span className="sr-only">Quitar</span></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-nh-border">
                    {lineas.map((l, i) => {
                      const s = l.sugerida;
                      const factor = factorDe(l);
                      const pres = s.presentaciones.find((p) => p.id === l.presentacionId);
                      const v = valorarLineaOc(decimal(l.cantidad), decimal(l.costo), decimal(l.descuento), s.impuesto?.tarifaPct ?? null);
                      const base = Number(decimal(l.cantidad) || 0) * Number(factor);
                      const entrada = 'h-8 w-full rounded border bg-nh-canvas px-2 font-mono text-[12px] text-nh-strong outline-none focus:border-nh-primary-bright';
                      const borde = (c: string) => (errLinea(i, c) ? 'border-nh-danger' : 'border-nh-border');
                      return (
                        <tr key={s.producto.id} className="text-nh-text">
                          <td className={cn(td, 'max-w-280px')}>
                            <p className="font-mono font-semibold text-nh-strong">{s.producto.sku}</p>
                            <p className="truncate text-[11px] text-nh-muted">{s.producto.nombre}</p>
                            {s.referenciaProveedor && <p className="font-mono text-[10px] text-nh-muted">Ref. {s.referenciaProveedor}</p>}
                            {errLinea(i, 'productoId') && <p className="text-[11px] text-nh-danger">{errLinea(i, 'productoId')}</p>}
                          </td>
                          <td className={td}>
                            <label className="sr-only" htmlFor={`oc-empaque-${i}`}>Empaque de {s.producto.sku}</label>
                            <select id={`oc-empaque-${i}`} value={l.presentacionId} onChange={(e) => cambiarEmpaque(i, e.target.value)} className={cn(entrada, borde('presentacionId'))}>
                              {s.presentaciones.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {Number(p.factor) === 1 ? p.codigo : `${p.codigo} × ${formatoCantidad(p.factor)} ${s.producto.unidadBase}`}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className={td}>
                            <label className="sr-only" htmlFor={`oc-cantidad-${i}`}>Cantidad de {s.producto.sku}</label>
                            <input
                              id={`oc-cantidad-${i}`}
                              inputMode="decimal"
                              value={l.cantidad}
                              aria-invalid={Boolean(errLinea(i, 'cantidad'))}
                              onChange={(e) => cambiarLinea(i, { cantidad: e.target.value })}
                              className={cn(entrada, 'text-right', borde('cantidad'))}
                            />
                            {Number(factor) !== 1 && base > 0 && (
                              <p className="mt-0.5 text-right text-[10px] text-nh-muted">
                                = {formatoCantidadInv(base)} {s.producto.unidadBase}
                              </p>
                            )}
                            {errLinea(i, 'cantidad') && <p className="text-[11px] text-nh-danger">{errLinea(i, 'cantidad')}</p>}
                          </td>
                          <td className={td}>
                            <label className="sr-only" htmlFor={`oc-costo-${i}`}>Costo por {pres?.codigo ?? 'empaque'} de {s.producto.sku}</label>
                            <input
                              id={`oc-costo-${i}`}
                              inputMode="decimal"
                              value={l.costo}
                              placeholder="0"
                              aria-invalid={Boolean(errLinea(i, 'costoUnitario'))}
                              onChange={(e) => cambiarLinea(i, { costo: e.target.value, costoEditado: true })}
                              className={cn(entrada, 'text-right', borde('costoUnitario'))}
                            />
                            <p className="mt-0.5 text-right text-[10px] text-nh-muted" title={s.origenCosto ? `Costo de partida: ${ORIGEN[s.origenCosto]}` : undefined}>
                              {l.costoEditado ? 'editado' : s.origenCosto ? ORIGEN[s.origenCosto] : ''}
                            </p>
                            {errLinea(i, 'costoUnitario') && <p className="text-[11px] text-nh-danger">{errLinea(i, 'costoUnitario')}</p>}
                          </td>
                          <td className={td}>
                            <label className="sr-only" htmlFor={`oc-descuento-${i}`}>Descuento de {s.producto.sku}</label>
                            <input
                              id={`oc-descuento-${i}`}
                              inputMode="decimal"
                              value={l.descuento}
                              onChange={(e) => cambiarLinea(i, { descuento: e.target.value, descuentoEditado: true })}
                              className={cn(entrada, 'text-right', borde('descuentoPct'))}
                            />
                            {errLinea(i, 'descuentoPct') && <p className="text-[11px] text-nh-danger">{errLinea(i, 'descuentoPct')}</p>}
                          </td>
                          <td className={cn(td, 'whitespace-nowrap pt-3 text-right font-mono text-nh-muted')}>
                            {s.impuesto ? formatoPorcentaje(s.impuesto.tarifaPct) : 'Excluido'}
                          </td>
                          <td className={cn(td, 'whitespace-nowrap pt-3 text-right font-mono font-semibold text-nh-strong')}>{formatoPesos(v.subtotal)}</td>
                          <td className={cn(td, 'pt-2 text-right')}>
                            <IconButton etiqueta={`Quitar ${s.producto.sku}`} onClick={() => setLineas((ls) => ls.filter((_, j) => j !== i))} className="text-nh-muted hover:bg-white/5 hover:text-nh-danger">
                              <Trash2 size={14} />
                            </IconButton>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="border-t border-nh-border text-[12px]">
                    {[
                      ['Subtotal', totales.subtotal],
                      ['IVA', totales.impuestos],
                    ].map(([t, v]) => (
                      <tr key={t as string}>
                        <td colSpan={6} className="px-2 pt-2 text-right text-nh-muted">{t}</td>
                        <td className="px-2 pt-2 text-right font-mono text-nh-strong">{formatoPesos(v as number)}</td>
                        <td />
                      </tr>
                    ))}
                    <tr>
                      <td colSpan={6} className="px-2 py-2 text-right font-semibold text-nh-strong">Total</td>
                      <td className="px-2 py-2 text-right font-mono text-[14px] font-semibold text-nh-strong">{formatoPesos(totales.total)}</td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
            {lineas.length === 0 && (
              <p className="flex items-center justify-center gap-2 py-6 text-[13px] text-nh-muted">
                <FileText size={16} aria-hidden /> Agregue productos, o genere la orden desde{' '}
                <Link href="/inventario/reposicion" className="text-nh-primary-bright hover:underline">
                  las sugerencias de compra
                </Link>
                .
              </p>
            )}
          </div>
        </Card>
      </form>
    </div>
  );
}