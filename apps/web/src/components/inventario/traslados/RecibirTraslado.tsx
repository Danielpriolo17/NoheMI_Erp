'use client';

import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, EyeOff, Minus, PackageCheck, Plus, ScanBarcode, Send } from 'lucide-react';
import { ConteoTraslado, LecturaCodigo, TrasladoDetalle, TrasladoRecibido } from '@nohemi/contracts';
import { Alerta, Badge, Boton, Card, IconButton, cn } from '@nohemi/ui';
import { Cargando } from '@/components/comun/Cargando';
import { DialogoConfirmacion } from '@/components/comun/DialogoConfirmacion';
import { Migas } from '@/components/comun/Migas';
import { EntradaSeries } from '@/components/inventario/EntradaSeries';
import { useRecurso } from '@/hooks/useRecurso';
import { api, ErrorApi } from '@/lib/api';
import { formatoCantidad } from '@/lib/catalogo';
import { borrarBorrador, guardarBorrador, leerBorrador, normalizarNumero } from '@/lib/compras';
import { erroresDeApi, erroresPorCampo } from '@/lib/formularios';
import { claveBorradorTraslado } from '@/lib/traslados';

type Conteo = Record<string, { cantidad: string; series: string[] }>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sumar = (a: string, b: number) => String(Math.max(0, Math.round((Number(normalizarNumero(a) || 0) + b) * 10000) / 10000));

/** RF-10 · Confirmación en el destino por conteo ciego. Lo no contado queda en investigación. */
export function RecibirTraslado({ id }: { id: string }) {
  const traslado = useRecurso(UUID.test(id) ? `/inventario/traslados/${id}` : null, TrasladoDetalle);
  const clave = claveBorradorTraslado(id);
  const [conteo, setConteo] = useState<Conteo>(() => leerBorrador<Conteo>(clave) ?? {});
  const [codigo, setCodigo] = useState('');
  const [lectura, setLectura] = useState<{ ok: boolean; texto: string } | null>(null);
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [confirmar, setConfirmar] = useState(false);
  const [resultado, setResultado] = useState<TrasladoRecibido | null>(null);
  const escaner = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!resultado) guardarBorrador(clave, conteo);
  }, [conteo, clave, resultado]);

  if (!UUID.test(id) || (traslado.error && !traslado.datos)) {
    return (
      <div className="mx-auto max-w-xl pt-10">
        <Card icono={<PackageCheck size={20} strokeWidth={1.75} />} titulo="Traslado no encontrado" descripcion={traslado.error ?? 'La dirección no corresponde a un traslado.'} />
      </div>
    );
  }
  const t = traslado.datos;
  if (!t) return <Cargando mensaje="Cargando traslado…" />;

  if (resultado) {
    const ok = resultado.estado === 'RECIBIDO';
    return (
      <div className="mx-auto max-w-2xl space-y-5 pt-6">
        <Card
          icono={<CheckCircle2 size={20} strokeWidth={1.75} />}
          titulo={`Traslado ${t.numero} recibido`}
          descripcion={
            ok
              ? 'El conteo coincide con lo despachado: la mercancía ya está en el inventario de esta bodega.'
              : resultado.productosConFaltante === 1
                ? `Lo contado ya entró al inventario. El producto con faltante quedó en investigación a cargo de ${t.responsableTransporte}.`
                : `Lo contado ya entró al inventario. ${resultado.productosConFaltante} productos con faltante quedaron en investigación a cargo de ${t.responsableTransporte}.`
          }
        >
          <Link href={`/inventario/traslados/${t.id}`} className="text-[13px] text-nh-primary-bright hover:underline">
            Ver el traslado
          </Link>
        </Card>
      </div>
    );
  }
  if (t.estado !== 'EN_TRANSITO') {
    return (
      <div className="mx-auto max-w-xl pt-10">
        <Card icono={<PackageCheck size={20} strokeWidth={1.75} />} titulo={`${t.numero} ya no está en tránsito`} descripcion="Este traslado ya fue recibido o anulado.">
          <Link href={`/inventario/traslados/${t.id}`} className="text-[13px] text-nh-primary-bright hover:underline">
            Ver el traslado
          </Link>
        </Card>
      </div>
    );
  }

  const item = (productoId: string) => conteo[productoId] ?? { cantidad: '', series: [] };
  const cambiar = (productoId: string, cambio: Partial<{ cantidad: string; series: string[] }>) => setConteo((c) => ({ ...c, [productoId]: { ...item(productoId), ...cambio } }));

  const leer = async () => {
    const c = codigo.trim();
    if (!c) return;
    setCodigo('');
    try {
      const r = await api(`/catalogo/codigo/${encodeURIComponent(c)}`, { esquema: LecturaCodigo });
      const l = t.lineasDetalle.find((x) => x.producto.id === r.producto.id);
      if (!l) {
        setLectura({ ok: false, texto: `${r.producto.sku} no viene en este traslado` });
      } else {
        cambiar(l.producto.id, { cantidad: sumar(item(l.producto.id).cantidad, Number(r.presentacion.factor)) });
        setLectura({ ok: true, texto: `${l.producto.sku}: +${formatoCantidad(r.presentacion.factor)} ${l.producto.unidadBase}` });
      }
    } catch (e) {
      setLectura({ ok: false, texto: e instanceof ErrorApi && e.estado === 404 ? `Código ${c} no encontrado en el catálogo` : e instanceof Error ? e.message : 'No fue posible leer el código' });
    }
    escaner.current?.focus();
  };
  const alTeclear = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    void leer();
  };

  const datos = () =>
    ConteoTraslado.safeParse({
      lineas: t.lineasDetalle.map((l) => ({ productoId: l.producto.id, recibidaBase: normalizarNumero(item(l.producto.id).cantidad) || '0', series: item(l.producto.id).series })),
    });
  const revisar = () => {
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
      const r = await api(`/inventario/traslados/${t.id}/recibir`, { metodo: 'POST', cuerpo: d.data, esquema: TrasladoRecibido });
      borrarBorrador(clave);
      setResultado(r);
      setConfirmar(false);
    } catch (err) {
      const r = erroresDeApi(err);
      setErrores(r.campos);
      throw new Error(r.general ?? 'Revise el conteo.');
    }
  };
  const sinContar = t.lineasDetalle.filter((l) => !Number(normalizarNumero(item(l.producto.id).cantidad) || 0));

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <Migas
        items={[
          { titulo: 'Inicio', href: '/' },
          { titulo: 'Inventario y Compras', href: '/inventario' },
          { titulo: 'Traslados', href: '/inventario/traslados' },
          { titulo: t.numero, href: `/inventario/traslados/${t.id}` },
          { titulo: 'Recibir' },
        ]}
      />
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold text-nh-strong">Confirmar recepción · {t.numero}</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">
            Desde {t.origen.sucursal} · {t.origen.nombre}, transportado por {t.responsableTransporte}
          </p>
        </div>
        <Boton icono={<Send size={15} />} onClick={revisar}>
          Confirmar conteo
        </Boton>
      </header>

      <Alerta tono="info" icono={<EyeOff size={15} />}>
        Cuente o escanee lo que llegó físicamente. El conteo se guarda en este navegador mientras lo termina.
      </Alerta>
      {general && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{general}</Alerta>}

      <Card icono={<PackageCheck size={20} strokeWidth={1.75} />} titulo="Conteo">
        <div className="space-y-4">
          <div>
            <label htmlFor="escaner-traslado" className="mb-1.5 block text-[12px] font-medium text-nh-text">
              Escanear código de barras
            </label>
            <div className="relative">
              <ScanBarcode size={16} className="pointer-events-none absolute inset-y-0 left-3 my-auto text-nh-muted" aria-hidden />
              <input
                id="escaner-traslado"
                ref={escaner}
                autoFocus
                value={codigo}
                onChange={(e) => setCodigo(e.target.value)}
                onKeyDown={alTeclear}
                placeholder="Cada lectura suma una unidad o un empaque…"
                autoComplete="off"
                spellCheck={false}
                className="h-11 w-full rounded-md border border-nh-border bg-nh-canvas pl-9 pr-3 font-mono text-sm text-nh-strong outline-none placeholder:font-sans placeholder:text-nh-muted/70 focus:border-nh-primary-bright focus:ring-1 focus:ring-nh-primary-bright"
              />
            </div>
            {lectura && (
              <p role="status" className={cn('mt-1 text-[12px]', lectura.ok ? 'text-nh-success' : 'text-nh-warning')}>
                {lectura.texto}
              </p>
            )}
          </div>
          <ul className="-mx-4 divide-y divide-nh-border border-y border-nh-border">
            {t.lineasDetalle.map((l, i) => {
              const it = item(l.producto.id);
              const err = errores[`lineas.${i}.recibidaBase`];
              return (
                <li key={l.id} className="grid gap-3 px-4 py-3 md:grid-cols-[minmax(0,1fr)_auto]">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2">
                      <span className="font-mono text-[13px] font-semibold text-nh-strong">{l.producto.sku}</span>
                      {l.producto.controlaSerie && <Badge tono="primario">Con serie</Badge>}
                    </p>
                    <p className="truncate text-[12px] text-nh-muted">{l.producto.nombre}</p>
                  </div>
                  <div>
                    <label htmlFor={`tr-recibida-${i}`} className="mb-1 block text-[11px] text-nh-muted">
                      Contadas ({l.producto.unidadBase})
                    </label>
                    <div className="flex items-center gap-1">
                      <IconButton etiqueta={`Restar uno a ${l.producto.sku}`} onClick={() => cambiar(l.producto.id, { cantidad: sumar(it.cantidad, -1) })} className="text-nh-muted hover:bg-white/5">
                        <Minus size={14} />
                      </IconButton>
                      <input
                        id={`tr-recibida-${i}`}
                        inputMode="decimal"
                        value={it.cantidad}
                        placeholder="0"
                        aria-invalid={Boolean(err)}
                        onChange={(e) => cambiar(l.producto.id, { cantidad: e.target.value })}
                        className={cn(
                          'h-9 w-28 rounded border bg-nh-canvas px-2 text-right font-mono text-[13px] text-nh-strong outline-none focus:border-nh-primary-bright',
                          err ? 'border-nh-danger' : 'border-nh-border',
                        )}
                      />
                      <IconButton etiqueta={`Sumar uno a ${l.producto.sku}`} onClick={() => cambiar(l.producto.id, { cantidad: sumar(it.cantidad, 1) })} className="text-nh-muted hover:bg-white/5">
                        <Plus size={14} />
                      </IconButton>
                    </div>
                    {err && <p className="mt-0.5 text-[11px] text-nh-danger">{err}</p>}
                  </div>
                  {l.producto.controlaSerie && (
                    <div className="md:col-span-2">
                      <EntradaSeries
                        etiqueta={`Series de ${l.producto.sku} que llegaron`}
                        series={it.series}
                        esperadas={Number(normalizarNumero(it.cantidad) || 0)}
                        onCambiar={(series) => cambiar(l.producto.id, { series })}
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </Card>

      {confirmar && (
        <DialogoConfirmacion titulo="Confirmar el conteo" textoConfirmar="Confirmar recepción" onConfirmar={enviar} onCancelar={() => setConfirmar(false)}>
          <p>Lo contado entra al inventario de {t.destino.nombre}. Si falta algo frente a lo despachado, queda en investigación a cargo de {t.responsableTransporte}. No se puede modificar después.</p>
          {sinContar.length > 0 && <p className="mt-2 text-nh-warning">Sin contar: {sinContar.map((l) => l.producto.sku).join(', ')}. Quedarán como faltantes completos.</p>}
        </DialogoConfirmacion>
      )}
    </div>
  );
}