'use client';

import { type FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, ArrowRightLeft, Package, Send, Trash2, Truck } from 'lucide-react';
import { ExistenciasProducto, ListaBodegas, NuevoTraslado, type ResponsableTransporte, TrasladoCreado } from '@nohemi/contracts';
import { Alerta, Badge, Boton, Campo, Card, IconButton, Selector, cn } from '@nohemi/ui';
import { SelectorProducto } from '@/components/catalogo/SelectorProducto';
import { DialogoConfirmacion } from '@/components/comun/DialogoConfirmacion';
import { Migas } from '@/components/comun/Migas';
import { EntradaSeries } from '@/components/inventario/EntradaSeries';
import { useRecurso } from '@/hooks/useRecurso';
import { api } from '@/lib/api';
import { normalizarNumero } from '@/lib/compras';
import { erroresDeApi, erroresPorCampo } from '@/lib/formularios';
import { formatoCantidadInv } from '@/lib/inventario';
import { SelectorResponsable } from './SelectorResponsable';

interface LineaForm {
  productoId: string;
  sku: string;
  nombre: string;
  unidadBase: string;
  controlaSerie: boolean;
  /** Disponible en el origen (por bodega). */
  existencias: Record<string, string>;
  cantidad: string;
  series: string[];
}

/** RF-10 · Despacho: sale del origen a la bodega virtual En Tránsito de la sede destino. */
export function FormTraslado() {
  const router = useRouter();
  const bodegas = useRecurso('/inventario/bodegas', ListaBodegas);
  const fisicas = (bodegas.datos ?? []).filter((b) => !b.esVirtual);
  const [origenId, setOrigenId] = useState('');
  const [destinoId, setDestinoId] = useState('');
  const [responsable, setResponsable] = useState<ResponsableTransporte | null>(null);
  const [transportador, setTransportador] = useState('');
  const [placa, setPlaca] = useState('');
  const [lineas, setLineas] = useState<LineaForm[]>([]);
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [confirmar, setConfirmar] = useState(false);

  useEffect(() => {
    if (!origenId && fisicas.length > 0) setOrigenId(fisicas.find((b) => b.tipo === 'ALMACEN')?.id ?? fisicas[0]?.id ?? '');
  }, [origenId, fisicas]);

  const origen = fisicas.find((b) => b.id === origenId);
  const destino = fisicas.find((b) => b.id === destinoId);

  const agregar = async (p: { id: string; sku: string; nombre: string; unidadBase: { codigo: string }; controlaSerie: boolean }) => {
    const e = await api(`/inventario/existencias/producto/${p.id}`, { esquema: ExistenciasProducto }).catch(() => null);
    setLineas((ls) => [
      ...ls,
      {
        productoId: p.id,
        sku: p.sku,
        nombre: p.nombre,
        unidadBase: p.unidadBase.codigo,
        controlaSerie: p.controlaSerie,
        existencias: Object.fromEntries((e?.porBodega ?? []).map((x) => [x.bodega.id, x.disponible])),
        cantidad: '',
        series: [],
      },
    ]);
  };
  const cambiar = (productoId: string, cambio: Partial<LineaForm>) => setLineas((ls) => ls.map((l) => (l.productoId === productoId ? { ...l, ...cambio } : l)));

  const datos = () =>
    NuevoTraslado.safeParse({
      bodegaOrigenId: origenId,
      bodegaDestinoId: destinoId,
      responsableTransporteId: responsable?.id ?? '',
      transportador,
      vehiculoPlaca: placa,
      lineas: lineas.map((l) => ({ productoId: l.productoId, cantidadBase: normalizarNumero(l.cantidad), series: l.series })),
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

  const despachar = async () => {
    const d = datos();
    if (!d.success) return;
    try {
      const r = await api('/inventario/traslados', { metodo: 'POST', cuerpo: d.data, esquema: TrasladoCreado });
      router.push(`/inventario/traslados/${r.id}?creado=1`);
    } catch (err) {
      const r = erroresDeApi(err);
      setErrores(r.campos);
      throw new Error(r.general ?? 'Revise los campos marcados.');
    }
  };

  const errLinea = (i: number, c: string) => errores[`lineas.${i}.${c}`];

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Inventario y Compras', href: '/inventario' }, { titulo: 'Traslados', href: '/inventario/traslados' }, { titulo: 'Nuevo' }]} />
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold text-nh-strong">Nuevo traslado</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">La mercancía sale ya del origen y queda «En tránsito» hasta que la bodega de destino la cuente y confirme (RF-10).</p>
        </div>
        <Boton type="submit" form="form-traslado" icono={<Send size={15} />} disabled={lineas.length === 0}>
          Despachar
        </Boton>
      </header>

      {general && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{general}</Alerta>}

      <form id="form-traslado" onSubmit={revisar} noValidate className="space-y-5">
        <Card icono={<ArrowRightLeft size={20} strokeWidth={1.75} />} titulo="Origen, destino y transporte">
          <div className="grid gap-4 md:grid-cols-2">
            <Selector
              etiqueta="Bodega de origen"
              vacia="Seleccione…"
              opciones={fisicas.map((b) => ({ valor: b.id, etiqueta: `${b.sucursal} · ${b.nombre} (${b.codigo})` }))}
              value={origenId}
              error={errores.bodegaOrigenId}
              onChange={(e) => setOrigenId(e.target.value)}
            />
            <Selector
              etiqueta="Bodega de destino"
              vacia="Seleccione…"
              opciones={fisicas.filter((b) => b.id !== origenId).map((b) => ({ valor: b.id, etiqueta: `${b.sucursal} · ${b.nombre} (${b.codigo})` }))}
              value={destinoId}
              error={errores.bodegaDestinoId}
              ayuda={destino && origen && destino.sucursalId !== origen.sucursalId ? 'Entre sedes: se imprime la guía para el transportador.' : undefined}
              onChange={(e) => setDestinoId(e.target.value)}
            />
            <SelectorResponsable valor={responsable} onElegir={setResponsable} error={errores.responsableTransporteId} />
            <div className="grid grid-cols-[1fr_140px] gap-3">
              <Campo
                etiqueta="Transportador (opcional)"
                value={transportador}
                maxLength={120}
                placeholder="Empresa o conductor"
                error={errores.transportador}
                onChange={(e) => setTransportador(e.target.value)}
              />
              <Campo
                etiqueta="Placa (opcional)"
                value={placa}
                maxLength={10}
                error={errores.vehiculoPlaca}
                onChange={(e) => setPlaca(e.target.value.toUpperCase())}
                className="[&_input]:font-mono"
              />
            </div>
          </div>
        </Card>

        <Card icono={<Package size={20} strokeWidth={1.75} />} titulo="Mercancía" descripcion="Cantidades en la unidad base del producto." extra={<span className="font-mono text-[12px] text-nh-muted">{lineas.length} productos</span>}>
          <div className="space-y-4">
            <SelectorProducto
              etiqueta="Agregar producto"
              placeholder={origenId ? 'Escanee o busque por SKU o nombre…' : 'Elija primero el origen'}
              disabled={!origenId}
              excluir={new Set(lineas.map((l) => l.productoId))}
              bloqueo={(p) => (p.esKit ? 'Es un kit' : p.estado !== 'ACTIVO' ? 'No activo' : null)}
              onElegir={(p) => void agregar(p)}
            />
            {errores.lineas && <p className="text-[12px] text-nh-danger">{errores.lineas}</p>}
            {lineas.length > 0 && (
              <ul className="-mx-4 divide-y divide-nh-border border-y border-nh-border">
                {lineas.map((l, i) => {
                  const disponible = l.existencias[origenId] ?? '0';
                  const excede = Number(normalizarNumero(l.cantidad) || 0) > Number(disponible);
                  return (
                    <li key={l.productoId} className="grid gap-3 px-4 py-3 md:grid-cols-[minmax(0,1fr)_auto]">
                      <div className="min-w-0">
                        <p className="flex items-center gap-2">
                          <span className="font-mono text-[13px] font-semibold text-nh-strong">{l.sku}</span>
                          {l.controlaSerie && <Badge tono="primario">Con serie</Badge>}
                        </p>
                        <p className="truncate text-[12px] text-nh-muted">{l.nombre}</p>
                        <p className={cn('text-[11px]', Number(disponible) > 0 ? 'text-nh-muted' : 'text-nh-danger')}>
                          Disponible en {origen?.codigo ?? 'origen'}: <span className="font-mono">{formatoCantidadInv(disponible)} {l.unidadBase}</span>
                        </p>
                      </div>
                      <div className="flex items-start gap-2">
                        <div>
                          <label htmlFor={`tr-cantidad-${i}`} className="mb-1 block text-[11px] text-nh-muted">
                            Cantidad ({l.unidadBase})
                          </label>
                          <input
                            id={`tr-cantidad-${i}`}
                            inputMode="decimal"
                            value={l.cantidad}
                            aria-invalid={Boolean(errLinea(i, 'cantidadBase')) || excede}
                            onChange={(e) => cambiar(l.productoId, { cantidad: e.target.value })}
                            className={cn(
                              'h-9 w-32 rounded border bg-nh-canvas px-2 text-right font-mono text-[13px] text-nh-strong outline-none focus:border-nh-primary-bright',
                              errLinea(i, 'cantidadBase') || excede ? 'border-nh-danger' : 'border-nh-border',
                            )}
                          />
                          {(errLinea(i, 'cantidadBase') || excede) && <p className="mt-0.5 text-[11px] text-nh-danger">{errLinea(i, 'cantidadBase') ?? 'Supera lo disponible'}</p>}
                        </div>
                        <IconButton etiqueta={`Quitar ${l.sku}`} onClick={() => setLineas((ls) => ls.filter((x) => x.productoId !== l.productoId))} className="mt-5 text-nh-muted hover:bg-white/5 hover:text-nh-danger">
                          <Trash2 size={14} />
                        </IconButton>
                      </div>
                      {l.controlaSerie && (
                        <div className="md:col-span-2">
                          <EntradaSeries
                            etiqueta={`Series de ${l.sku} que salen`}
                            series={l.series}
                            esperadas={Number(normalizarNumero(l.cantidad) || 0)}
                            onCambiar={(series) => cambiar(l.productoId, { series })}
                          />
                          {errLinea(i, 'series') && <p className="mt-0.5 text-[11px] text-nh-danger">{errLinea(i, 'series')}</p>}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </Card>
      </form>

      {confirmar && (
        <DialogoConfirmacion titulo="Despachar traslado" textoConfirmar="Despachar" onConfirmar={despachar} onCancelar={() => setConfirmar(false)}>
          <p className="flex items-center gap-2">
            <Truck size={15} aria-hidden /> {origen?.codigo} → {destino?.codigo}
          </p>
          <p className="mt-2">
            Salen <strong className="text-nh-strong">{lineas.length}</strong> producto{lineas.length === 1 ? '' : 's'} del inventario de {origen?.nombre}. Quedan en tránsito a cargo de{' '}
            <strong className="text-nh-strong">{responsable?.nombre}</strong> hasta que {destino?.nombre} confirme la recepción contándolos.
          </p>
        </DialogoConfirmacion>
      )}
    </div>
  );
}