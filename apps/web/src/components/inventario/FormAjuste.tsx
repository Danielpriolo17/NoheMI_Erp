'use client';

import { type FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, ClipboardList, Info, Send, Trash2 } from 'lucide-react';
import {
  ExistenciasProducto, IdAjusteCreado, ListaBodegas, type MotivoAjuste, NOMBRES_MOTIVO_AJUSTE, NuevoAjuste, ProductoDetalle,
} from '@nohemi/contracts';
import { Alerta, AreaTexto, Boton, Card, IconButton, Kbd, Selector, cn } from '@nohemi/ui';
import { SelectorProducto } from '@/components/catalogo/SelectorProducto';
import { Migas } from '@/components/comun/Migas';
import { useAtajos } from '@/hooks/UseAtajos';
import { useRecurso } from '@/hooks/useRecurso';
import { api } from '@/lib/api';
import { etiquetaCombo } from '@/lib/atajos';
import { formatoCantidad, normalizarDecimal } from '@/lib/catalogo';
import { normalizarMonto } from '@/lib/formato';
import { erroresDeApi, erroresPorCampo } from '@/lib/formularios';
import { AYUDA_MOTIVO, formatoCantidadInv } from '@/lib/inventario';
import { useSesion } from '@/lib/sesion/SesionProvider';
import { EntradaSeries } from './EntradaSeries';

type Sentido = 'ENTRADA' | 'SALIDA';
/** Sentido obligatorio por motivo (null = el usuario elige). */
const SENTIDO: Readonly<Record<MotivoAjuste, Sentido | null>> = {
  INVENTARIO_INICIAL: 'ENTRADA',
  ERROR_DIGITACION: null,
  MERMA: 'SALIDA',
  ROTURA: 'SALIDA',
  ROBO: 'SALIDA',
};

interface Fila {
  readonly clave: string;
  readonly producto: {
    id: string;
    sku: string;
    nombre: string;
    controlaSerie: boolean;
    unidadBase: string;
    presentaciones: { id: string; codigo: string; factor: string; esBase: boolean }[];
  };
  readonly presentacionId: string;
  readonly sentido: Sentido;
  readonly cantidad: string;
  readonly costo: string;
  readonly series: readonly string[];
}

const th = 'px-2 py-2 text-left font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-top first:pl-4 last:pr-4';
const entrada =
  'h-9 w-full rounded-md border bg-nh-canvas px-2 text-[13px] text-nh-strong outline-none focus:border-nh-primary-bright focus:ring-1 focus:ring-nh-primary-bright disabled:cursor-not-allowed disabled:opacity-60';

/** RF-11 · Propuesta de ajuste: no mueve el Kardex hasta que gerencia la apruebe. */
export function FormAjuste() {
  const router = useRouter();
  const { tieneCapacidad } = useSesion();
  const verCostos = tieneCapacidad('campo:ver_costos');
  const bodegas = useRecurso('/inventario/bodegas', ListaBodegas);
  const [bodegaId, setBodegaId] = useState('');
  const [motivo, setMotivo] = useState<MotivoAjuste>('INVENTARIO_INICIAL');
  const [justificacion, setJustificacion] = useState('');
  const [filas, setFilas] = useState<Fila[]>([]);
  const [disponibles, setDisponibles] = useState<Record<string, string>>({});
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const fisicas = (bodegas.datos ?? []).filter((b) => !b.esVirtual);
  // Con una sola bodega física, se elige sola
  useEffect(() => {
    if (!bodegaId && fisicas.length === 1) setBodegaId(fisicas[0]?.id ?? '');
  }, [bodegaId, fisicas]);

  // Existencia de cada producto en la bodega elegida (referencia para las salidas)
  const ids = filas.map((f) => f.producto.id).join(',');
  useEffect(() => {
    if (!bodegaId || !ids) return;
    let vigente = true;
    void Promise.all(
      ids.split(',').map(async (id) => {
        const r = await api(`/inventario/existencias/producto/${id}`, { esquema: ExistenciasProducto }).catch(() => null);
        return [id, r?.porBodega.find((b) => b.bodega.id === bodegaId)?.disponible ?? '0'] as const;
      }),
    ).then((pares) => vigente && setDisponibles(Object.fromEntries(pares)));
    return () => {
      vigente = false;
    };
  }, [bodegaId, ids]);

  const sentidoFijo = SENTIDO[motivo];
  const cambiarMotivo = (m: MotivoAjuste) => {
    setMotivo(m);
    const fijo = SENTIDO[m];
    if (fijo) setFilas((xs) => xs.map((f) => ({ ...f, sentido: fijo, ...(fijo === 'SALIDA' ? { costo: '' } : {}) })));
  };
  const cambiar = (clave: string, parcial: Partial<Fila>) => {
    setFilas((xs) => xs.map((f) => (f.clave === clave ? { ...f, ...parcial } : f)));
    setErrores({});
  };

  const agregar = async (productoId: string) => {
    setGeneral(null);
    try {
      const p = await api(`/catalogo/productos/${productoId}`, { esquema: ProductoDetalle });
      const presentaciones = p.presentaciones
        .filter((x) => x.estado === 'ACTIVO')
        .map((x) => ({ id: x.id, codigo: x.unidad.codigo, factor: x.factor, esBase: x.esBase }))
        .sort((a, b) => Number(b.esBase) - Number(a.esBase) || Number(a.factor) - Number(b.factor));
      setFilas((xs) => [
        ...xs,
        {
          clave: p.id,
          producto: { id: p.id, sku: p.sku, nombre: p.nombre, controlaSerie: p.controlaSerie, unidadBase: p.unidadBase.codigo, presentaciones },
          presentacionId: presentaciones.find((x) => x.esBase)?.id ?? '',
          sentido: sentidoFijo ?? 'ENTRADA',
          cantidad: '',
          costo: '',
          series: [],
        },
      ]);
    } catch (e) {
      setGeneral(e instanceof Error ? e.message : 'No fue posible cargar el producto');
    }
  };

  const factorDe = (f: Fila) => Number(f.producto.presentaciones.find((p) => p.id === f.presentacionId)?.factor ?? 1);
  const baseDe = (f: Fila) => Number(normalizarDecimal(f.cantidad) || 0) * factorDe(f);

  const enviar = async (e?: FormEvent) => {
    e?.preventDefault();
    if (enviando) return;
    setGeneral(null);
    const cuerpo = {
      bodegaId,
      motivo,
      justificacion,
      lineas: filas.map((f) => {
        const base = f.producto.presentaciones.find((p) => p.id === f.presentacionId)?.esBase;
        return {
          productoId: f.producto.id,
          ...(base ? {} : { presentacionId: f.presentacionId }),
          sentido: f.sentido,
          cantidad: normalizarDecimal(f.cantidad),
          costoUnitario: f.sentido === 'ENTRADA' && f.costo.trim() ? normalizarMonto(f.costo) : null,
          series: [...f.series],
        };
      }),
    };
    const datos = NuevoAjuste.safeParse(cuerpo);
    if (!datos.success) {
      setErrores(erroresPorCampo(datos.error.issues));
      setGeneral('Revise los campos marcados.');
      return;
    }
    setEnviando(true);
    try {
      const r = await api('/inventario/ajustes', { metodo: 'POST', cuerpo: datos.data, esquema: IdAjusteCreado });
      router.push(`/inventario/ajustes/${r.id}?creado=1`);
      return;
    } catch (err) {
      const r = erroresDeApi(err);
      setErrores(r.campos);
      setGeneral(r.general ?? 'Revise los campos marcados.');
    }
    setEnviando(false);
  };

  useAtajos({ 'ctrl+s': () => void enviar() });

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Inventario y Compras', href: '/inventario' }, { titulo: 'Ajustes', href: '/inventario/ajustes' }, { titulo: 'Proponer ajuste' }]} />
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold text-nh-strong">Proponer ajuste de inventario</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">Queda pendiente: solo afecta el Kardex cuando gerencia lo aprueba (RF-11).</p>
        </div>
        <Link href="/inventario/ajustes" className="inline-flex">
          <Boton variante="secundario" tabIndex={-1}>
            Cancelar
          </Boton>
        </Link>
        <Boton type="submit" form="form-ajuste" icono={<Send size={15} />} cargando={enviando} disabled={filas.length === 0}>
          Enviar a aprobación
          <Kbd className="ml-1 hidden border-white/30 bg-white/10 text-white sm:inline-flex">{etiquetaCombo('ctrl+s')}</Kbd>
        </Boton>
      </header>

      {general && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{general}</Alerta>}
      {!verCostos && (
        <Alerta tono="info" icono={<Info size={15} />}>
          Registre solo cantidades: los costos de las entradas los asigna quien aprueba.
        </Alerta>
      )}

      <form id="form-ajuste" onSubmit={(e) => void enviar(e)} noValidate className="space-y-5">
        <Card icono={<ClipboardList size={20} strokeWidth={1.75} />} titulo="Datos del ajuste">
          <div className="grid gap-4 md:grid-cols-2">
            <Selector
              etiqueta="Bodega"
              vacia="Seleccione…"
              opciones={fisicas.map((b) => ({ valor: b.id, etiqueta: `${b.sucursal} · ${b.nombre} (${b.codigo})` }))}
              value={bodegaId}
              error={errores.bodegaId}
              onChange={(e) => setBodegaId(e.target.value)}
            />
            <Selector
              etiqueta="Motivo"
              opciones={(Object.keys(NOMBRES_MOTIVO_AJUSTE) as MotivoAjuste[]).map((m) => ({ valor: m, etiqueta: NOMBRES_MOTIVO_AJUSTE[m] }))}
              value={motivo}
              ayuda={AYUDA_MOTIVO[motivo]}
              error={errores.motivo}
              onChange={(e) => cambiarMotivo(e.target.value as MotivoAjuste)}
            />
            <AreaTexto
              etiqueta="Justificación"
              className="md:col-span-2"
              rows={2}
              maxLength={500}
              placeholder="Qué pasó, quién lo constató y con qué soporte (acta, reporte de vigilancia, conteo…)"
              value={justificacion}
              error={errores.justificacion}
              onChange={(e) => setJustificacion(e.target.value)}
            />
          </div>
        </Card>

        <Card titulo="Productos" descripcion="Cuente en la presentación que tenga a mano: se convierte a la unidad base.">
          {filas.length > 0 && (
            <div className="-mx-4 mb-3 overflow-x-auto">
              <table className="w-full min-w-980px text-[12px] tabular-nums">
                <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
                  <tr>
                    <th scope="col" className={th}>Producto</th>
                    <th scope="col" className={cn(th, 'w-28')}>Sentido</th>
                    <th scope="col" className={cn(th, 'w-28 text-right')}>Cantidad</th>
                    <th scope="col" className={cn(th, 'w-40')}>Presentación</th>
                    {verCostos && <th scope="col" className={cn(th, 'w-36 text-right')}>Costo unit.</th>}
                    <th scope="col" className={th}>Series</th>
                    <th scope="col" className={th}><span className="sr-only">Acciones</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-nh-border">
                  {filas.map((f, i) => {
                    const err = (c: string) => errores[`lineas.${i}.${c}`];
                    const base = baseDe(f);
                    const disponible = disponibles[f.producto.id];
                    const excede = f.sentido === 'SALIDA' && disponible !== undefined && base > Number(disponible);
                    const presentacion = f.producto.presentaciones.find((p) => p.id === f.presentacionId);
                    return (
                      <tr key={f.clave} className="text-nh-text">
                        <td className={cn(td, 'max-w-260px')}>
                          <p className="font-mono font-semibold text-nh-strong">{f.producto.sku}</p>
                          <p className="truncate text-[11px] text-nh-muted">{f.producto.nombre}</p>
                          {bodegaId && disponible !== undefined && (
                            <p className="text-[11px] text-nh-muted">
                              Disponible: {formatoCantidadInv(disponible)} {f.producto.unidadBase}
                            </p>
                          )}
                        </td>
                        <td className={td}>
                          <select
                            aria-label={`Sentido de ${f.producto.sku}`}
                            value={f.sentido}
                            disabled={sentidoFijo !== null}
                            onChange={(e) => cambiar(f.clave, { sentido: e.target.value as Sentido, ...(e.target.value === 'SALIDA' ? { costo: '' } : {}) })}
                            className={cn(entrada, 'border-nh-border', f.sentido === 'ENTRADA' ? 'text-nh-success' : 'text-nh-danger')}
                          >
                            <option value="ENTRADA">Entra</option>
                            <option value="SALIDA">Sale</option>
                          </select>
                        </td>
                        <td className={cn(td, 'text-right')}>
                          <input
                            aria-label={`Cantidad de ${f.producto.sku}`}
                            inputMode="decimal"
                            value={f.cantidad}
                            onChange={(e) => cambiar(f.clave, { cantidad: e.target.value })}
                            className={cn(entrada, 'text-right font-mono', err('cantidad') || excede ? 'border-nh-danger' : 'border-nh-border')}
                          />
                          {presentacion && !presentacion.esBase && base > 0 && (
                            <p className="mt-0.5 font-mono text-[11px] text-nh-muted">
                              = {formatoCantidad(base)} {f.producto.unidadBase}
                            </p>
                          )}
                          {(err('cantidad') ?? (excede ? 'Supera lo disponible' : null)) && <p className="mt-0.5 text-[11px] text-nh-danger">{err('cantidad') ?? 'Supera lo disponible'}</p>}
                        </td>
                        <td className={td}>
                          <select
                            aria-label={`Presentación de ${f.producto.sku}`}
                            value={f.presentacionId}
                            onChange={(e) => cambiar(f.clave, { presentacionId: e.target.value })}
                            className={cn(entrada, 'border-nh-border font-mono')}
                          >
                            {f.producto.presentaciones.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.codigo}
                                {p.esBase ? '' : ` × ${formatoCantidad(p.factor)}`}
                              </option>
                            ))}
                          </select>
                        </td>
                        {verCostos && (
                          <td className={cn(td, 'text-right')}>
                            <input
                              aria-label={`Costo unitario de ${f.producto.sku} por ${presentacion?.codigo ?? 'unidad'}`}
                              inputMode="decimal"
                              placeholder={f.sentido === 'SALIDA' ? 'Al CPP' : 'Lo asigna quien aprueba'}
                              disabled={f.sentido === 'SALIDA'}
                              value={f.costo}
                              onChange={(e) => cambiar(f.clave, { costo: e.target.value })}
                              className={cn(entrada, 'text-right font-mono placeholder:font-sans placeholder:text-[11px]', err('costoUnitario') ? 'border-nh-danger' : 'border-nh-border')}
                            />
                            {err('costoUnitario') && <p className="mt-0.5 text-[11px] text-nh-danger">{err('costoUnitario')}</p>}
                          </td>
                        )}
                        <td className={cn(td, 'min-w-240px')}>
                          {f.producto.controlaSerie ? (
                            <EntradaSeries
                              etiqueta={`Series de ${f.producto.sku}`}
                              series={f.series}
                              esperadas={Number.isInteger(base) && base > 0 ? base : null}
                              onCambiar={(series) => cambiar(f.clave, { series })}
                            />
                          ) : (
                            <span className="text-[11px] text-nh-muted">No controla serie</span>
                          )}
                          {err('series') && <p className="mt-0.5 text-[11px] text-nh-danger">{err('series')}</p>}
                        </td>
                        <td className={cn(td, 'text-right')}>
                          <IconButton etiqueta={`Quitar ${f.producto.sku}`} onClick={() => setFilas((xs) => xs.filter((x) => x.clave !== f.clave))} className="text-nh-muted hover:bg-white/5 hover:text-nh-danger">
                            <Trash2 size={15} />
                          </IconButton>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {errores.lineas && <p className="mb-2 text-[12px] text-nh-danger">{errores.lineas}</p>}
          <SelectorProducto
            etiqueta="Agregar producto"
            placeholder="Agregar producto: escanee o busque por SKU o nombre…"
            excluir={new Set(filas.map((f) => f.producto.id))}
            bloqueo={(p) => (p.esKit ? 'Es un kit' : p.estado === 'INACTIVO' ? 'Inactivo' : null)}
            onElegir={(p) => void agregar(p.id)}
          />
        </Card>
      </form>
    </div>
  );
}