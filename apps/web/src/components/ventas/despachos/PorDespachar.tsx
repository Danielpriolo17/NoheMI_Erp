'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Boxes, PackageCheck, Route, Sparkles, Truck } from 'lucide-react';
import { type OpcionesDespacho, PendientesDespacho, RutaDetalle } from '@nohemi/contracts';
import { Alerta, AreaTexto, Badge, Boton, Campo, Card, Kbd, Selector, cn } from '@nohemi/ui';
import { useAtajos } from '@/hooks/UseAtajos';
import { useRecurso } from '@/hooks/useRecurso';
import { api } from '@/lib/api';
import { etiquetaCombo } from '@/lib/atajos';
import { ESTADOS_ENTREGA, formatoKg, formatoM3, hoyLocal, ocupacion, sugerirCarga, sumar } from '@/lib/despachos';
import { hace } from '@/lib/entregas';
import { erroresDeApi } from '@/lib/formularios';
import { MedidorCarga } from './MedidorCarga';

const th = 'px-2 py-2 font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-middle first:pl-4 last:pr-4';

/**
 * RF-16 · Domicilios por despachar: lo que la bodega aún alista y lo listo para cargar, agrupado
 * por zona. Se eligen entregas, vehículo y conductor; la carga se mide contra la capacidad del
 * vehículo y «Sugerir carga» completa con las más antiguas que caben.
 */
export function PorDespachar({ opciones }: { opciones: OpcionesDespacho }) {
  const router = useRouter();
  // Arranca en la sede con más domicilios esperando ruta
  const [sucursalId, setSucursalId] = useState(() => [...opciones.sucursales].sort((a, b) => b.porDespachar - a.porDespachar)[0]?.id ?? '');
  const [zonaFiltro, setZonaFiltro] = useState('');
  const p = new URLSearchParams();
  if (sucursalId) p.set('sucursalId', sucursalId);
  if (zonaFiltro) p.set('zonaId', zonaFiltro);
  const pendientes = useRecurso(sucursalId ? `/despachos/pendientes?${p.toString()}` : null, PendientesDespacho);
  const [elegidas, setElegidas] = useState<string[]>([]);
  const [fecha, setFecha] = useState(hoyLocal());
  const [vehiculoId, setVehiculoId] = useState('');
  const [conductorId, setConductorId] = useState('');
  const [zonaId, setZonaId] = useState('');
  const [observaciones, setObservaciones] = useState('');
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [enCurso, setEnCurso] = useState(false);

  const zonas = opciones.zonas.filter((z) => z.sucursal.id === sucursalId);
  const listas = pendientes.datos?.listas ?? [];
  const vehiculo = opciones.vehiculos.find((v) => v.id === vehiculoId);
  const seleccion = listas.filter((e) => elegidas.includes(e.salidaId));
  const carga = sumar(seleccion);
  const o = ocupacion(carga, vehiculo);

  // Al cambiar de sede o de filtro, lo elegido que ya no se ve se suelta
  useEffect(() => {
    const visibles = new Set((pendientes.datos?.listas ?? []).map((e) => e.salidaId));
    setElegidas((x) => (x.every((id) => visibles.has(id)) ? x : x.filter((id) => visibles.has(id))));
  }, [pendientes.datos]);
  useEffect(() => {
    if (zonaFiltro && zonaFiltro !== 'SIN_ZONA') setZonaId(zonaFiltro);
  }, [zonaFiltro]);

  const grupos = useMemo(() => {
    const m = new Map<string, { nombre: string; entregas: typeof listas }>();
    for (const e of listas) {
      const k = e.zona?.id ?? 'SIN_ZONA';
      if (!m.has(k)) m.set(k, { nombre: e.zona?.nombre ?? 'Sin zona', entregas: [] });
      m.get(k)?.entregas.push(e);
    }
    return [...m.entries()].sort((a, b) => (a[0] === 'SIN_ZONA' ? 1 : b[0] === 'SIN_ZONA' ? -1 : a[1].nombre.localeCompare(b[1].nombre, 'es')));
  }, [listas]);

  const alternar = (id: string) => setElegidas((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]));

  const crear = async () => {
    const e: Record<string, string> = {};
    if (!seleccion.length) e.salidaIds = 'Elija al menos una entrega';
    if (!vehiculoId) e.vehiculoId = 'Elija el vehículo';
    if (!conductorId) e.conductorId = 'Elija el conductor';
    setErrores(e);
    if (Object.keys(e).length || o.excede) return;
    setEnCurso(true);
    setError(null);
    try {
      const r = await api('/despachos/rutas', {
        metodo: 'POST',
        cuerpo: { sucursalId, fecha, zonaId: zonaId || null, vehiculoId, conductorId, observaciones, salidaIds: seleccion.map((x) => x.salidaId) },
        esquema: RutaDetalle,
      });
      router.push(`/ventas/despachos/rutas/${r.id}`);
    } catch (x) {
      const er = erroresDeApi(x);
      setErrores(er.campos);
      setError(er.general ?? 'Revise los datos de la ruta');
      await pendientes.recargar();
    } finally {
      setEnCurso(false);
    }
  };

  useAtajos({ f9: () => void crear() });

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-[240px_240px_1fr]">
        <Selector
          etiqueta="Sede"
          opciones={opciones.sucursales.map((s) => ({ valor: s.id, etiqueta: s.porDespachar ? `${s.nombre} (${s.porDespachar})` : s.nombre }))}
          value={sucursalId}
          onChange={(e) => {
            setSucursalId(e.target.value);
            setZonaFiltro('');
            setZonaId('');
          }}
        />
        <Selector
          etiqueta="Zona"
          vacia="Todas las zonas"
          opciones={[...zonas.map((z) => ({ valor: z.id, etiqueta: z.nombre })), { valor: 'SIN_ZONA', etiqueta: 'Sin zona asignada' }]}
          value={zonaFiltro}
          onChange={(e) => setZonaFiltro(e.target.value)}
        />
      </div>
      {pendientes.error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{pendientes.error}</Alerta>}

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          <Card
            icono={<PackageCheck size={20} strokeWidth={1.75} />}
            titulo="Listas para cargar"
            descripcion={pendientes.datos ? `${listas.length} ${listas.length === 1 ? 'entrega alistada' : 'entregas alistadas'} sin ruta` : undefined}
          >
            {pendientes.datos && listas.length === 0 && <p className="py-8 text-center text-[13px] text-nh-muted">No hay domicilios alistados por despachar.</p>}
            {errores.salidaIds && <p className="mb-2 text-[12px] text-nh-danger">{errores.salidaIds}</p>}
            {grupos.map(([k, g]) => {
              const totales = sumar(g.entregas);
              const todas = g.entregas.every((e) => elegidas.includes(e.salidaId));
              return (
                <section key={k} className="-mx-4 border-t border-nh-border first:border-t-0">
                  <header className="flex flex-wrap items-center gap-3 bg-nh-canvas/60 px-4 py-2 text-[12px]">
                    <span className="font-semibold text-nh-strong">{g.nombre}</span>
                    <span className="font-mono text-nh-muted tabular-nums">
                      {g.entregas.length} · {formatoKg(totales.pesoKg)} · {formatoM3(totales.volumenM3)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setElegidas((x) => (todas ? x.filter((id) => !g.entregas.some((e) => e.salidaId === id)) : [...new Set([...x, ...g.entregas.map((e) => e.salidaId)])]))
                      }
                      className="ml-auto rounded px-1.5 py-0.5 text-[11px] text-nh-primary-bright hover:bg-white/5"
                    >
                      {todas ? 'Quitar la zona' : 'Elegir la zona'}
                    </button>
                  </header>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-760px text-left text-[12px] tabular-nums">
                      <tbody className="divide-y divide-nh-border">
                        {g.entregas.map((e) => {
                          const marcada = elegidas.includes(e.salidaId);
                          return (
                            <tr key={e.salidaId} onClick={() => alternar(e.salidaId)} className={cn('cursor-pointer text-nh-text hover:bg-white/0.03', marcada && 'bg-nh-primary/10')}>
                              <td className={cn(td, 'w-8')}>
                                <input
                                  type="checkbox"
                                  aria-label={`Elegir ${e.numero}`}
                                  checked={marcada}
                                  onChange={() => alternar(e.salidaId)}
                                  onClick={(x) => x.stopPropagation()}
                                  className="size-4 accent-nh-primary-bright"
                                />
                              </td>
                              <td className={td}>
                                <span className="font-mono font-semibold text-nh-strong">{e.numero}</span>
                                <span className="block font-mono text-[11px] text-nh-muted">{e.factura.documento}</span>
                              </td>
                              <td className={cn(td, 'max-w-300px')}>
                                <span className="block truncate font-medium text-nh-strong">{e.cliente}</span>
                                <span className="block truncate text-[11px] text-nh-muted">
                                  {e.direccion ? `${e.direccion.obra} · ${e.direccion.direccion}${e.direccion.ciudad ? `, ${e.direccion.ciudad}` : ''}` : 'Sin dirección'}
                                </span>
                              </td>
                              <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>
                                {formatoKg(e.pesoKg)}
                                <span className="block text-[11px] text-nh-muted">{formatoM3(e.volumenM3)}</span>
                              </td>
                              <td className={cn(td, 'w-6')}>
                                {e.sinMedidas && (
                                  <span title="Algún producto no tiene peso o volumen en el maestro: la carga real es mayor">
                                    <AlertTriangle size={14} className="text-nh-warning" aria-label="Productos sin peso o volumen" />
                                  </span>
                                )}
                              </td>
                              <td className={cn(td, 'whitespace-nowrap text-right text-[11px] text-nh-muted')}>{hace(e.creadoEn)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              );
            })}
          </Card>

          <Card
            icono={<Boxes size={20} strokeWidth={1.75} />}
            titulo="Todavía en bodega"
            descripcion="Domicilios cobrados que se están alistando: entran a la lista cuando la bodega los cierre."
          >
            {pendientes.datos && pendientes.datos.enBodega.length === 0 && <p className="py-4 text-center text-[13px] text-nh-muted">Nada pendiente en bodega.</p>}
            {pendientes.datos && pendientes.datos.enBodega.length > 0 && (
              <div className="-mx-4 overflow-x-auto">
                <table className="w-full min-w-640px text-left text-[12px] tabular-nums">
                  <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                    <tr>
                      <th scope="col" className={th}>Orden</th>
                      <th scope="col" className={th}>Cliente y obra</th>
                      <th scope="col" className={th}>Zona</th>
                      <th scope="col" className={th}>Estado</th>
                      <th scope="col" className={cn(th, 'text-right')}>Espera</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-nh-border">
                    {pendientes.datos.enBodega.map((o) => (
                      <tr key={o.alistamientoId} className="text-nh-text">
                        <td className={td}>
                          <span className="font-mono font-semibold text-nh-strong">{o.numero}</span>
                          <span className="block font-mono text-[11px] text-nh-muted">{o.factura.documento}</span>
                        </td>
                        <td className={cn(td, 'max-w-280px')}>
                          <span className="block truncate">{o.cliente}</span>
                          <span className="block truncate text-[11px] text-nh-muted">{o.obra ?? '—'}</span>
                        </td>
                        <td className={cn(td, 'text-[11px]')}>{o.zona?.nombre ?? <span className="text-nh-muted">Sin zona</span>}</td>
                        <td className={td}>
                          <Badge tono={ESTADOS_ENTREGA[o.estado]?.tono ?? 'neutro'}>{ESTADOS_ENTREGA[o.estado]?.etiqueta ?? o.estado}</Badge>
                        </td>
                        <td className={cn(td, 'whitespace-nowrap text-right text-[11px] text-nh-muted')}>{hace(o.creadoEn)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>

        <Card icono={<Route size={20} strokeWidth={1.75} />} titulo="Nueva ruta" descripcion={`${seleccion.length} ${seleccion.length === 1 ? 'entrega elegida' : 'entregas elegidas'}`} className="xl:sticky xl:top-4">
          <div className="space-y-3">
            {error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{error}</Alerta>}
            <Campo etiqueta="Fecha de reparto" type="date" value={fecha} min={hoyLocal()} error={errores.fecha} onChange={(e) => setFecha(e.target.value)} />
            <Selector
              etiqueta="Vehículo"
              vacia="Elija el vehículo"
              opciones={opciones.vehiculos.map((v) => ({
                valor: v.id,
                etiqueta: `${v.placa}${v.descripcion ? ` · ${v.descripcion}` : ''} · ${formatoKg(v.capacidadKg)}${v.tipo === 'TERCERO' ? ' · tercero' : ''}${v.enUso ? ` (en ${v.enUso})` : ''}`,
              }))}
              value={vehiculoId}
              error={errores.vehiculoId}
              onChange={(e) => setVehiculoId(e.target.value)}
            />
            <Selector
              etiqueta="Conductor"
              vacia="Elija el conductor"
              opciones={opciones.conductores.map((c) => ({ valor: c.id, etiqueta: `${c.nombre}${c.enRuta ? ` (en ${c.enRuta})` : ''}` }))}
              value={conductorId}
              error={errores.conductorId}
              onChange={(e) => setConductorId(e.target.value)}
            />
            {opciones.conductores.length === 0 && <p className="text-[11px] text-nh-warning">No hay usuarios activos con el rol de conductor.</p>}
            <Selector etiqueta="Zona de la ruta" vacia="Varias zonas" opciones={zonas.map((z) => ({ valor: z.id, etiqueta: z.nombre }))} value={zonaId} onChange={(e) => setZonaId(e.target.value)} />
            <MedidorCarga carga={carga} vehiculo={vehiculo} className="rounded-md border border-nh-border bg-nh-canvas/40 p-3" />
            {seleccion.some((e) => e.sinMedidas) && (
              <p className="flex items-start gap-1.5 text-[11px] text-nh-warning">
                <AlertTriangle size={13} className="mt-px shrink-0" aria-hidden /> Hay productos sin peso o volumen en el maestro: la carga real es mayor.
              </p>
            )}
            <AreaTexto etiqueta="Indicaciones para el conductor" rows={2} maxLength={250} value={observaciones} onChange={(e) => setObservaciones(e.target.value)} />
            <div className="flex flex-wrap gap-2">
              <Boton
                variante="secundario"
                icono={<Sparkles size={14} />}
                disabled={!vehiculo || listas.length === 0}
                title={vehiculo ? 'Completa con las entregas más antiguas que caben' : 'Elija primero el vehículo'}
                onClick={() => vehiculo && setElegidas(sugerirCarga(listas, elegidas, vehiculo))}
              >
                Sugerir carga
              </Boton>
              <Boton icono={<Truck size={15} />} cargando={enCurso} disabled={o.excede} onClick={() => void crear()} className="ml-auto">
                Crear ruta <Kbd className="ml-1">{etiquetaCombo('f9')}</Kbd>
              </Boton>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}