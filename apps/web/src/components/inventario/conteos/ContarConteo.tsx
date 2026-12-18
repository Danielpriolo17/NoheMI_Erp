'use client';

import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Check, CheckCircle2, ClipboardCheck, EyeOff, Loader2, Minus, PackagePlus, Plus, Printer, ScanBarcode, Search } from 'lucide-react';
import { ConteoDetalle, LecturaCodigo, LineaConteoCreada, type LineaConteoCiclico, RondaTerminada } from '@nohemi/contracts';
import { Alerta, Badge, Boton, Card, IconButton, cn } from '@nohemi/ui';
import { SelectorProducto } from '@/components/catalogo/SelectorProducto';
import { Cargando } from '@/components/comun/Cargando';
import { DialogoConfirmacion } from '@/components/comun/DialogoConfirmacion';
import { Migas } from '@/components/comun/Migas';
import { EntradaSeries } from '@/components/inventario/EntradaSeries';
import { useRecurso } from '@/hooks/useRecurso';
import { api, ErrorApi } from '@/lib/api';
import { formatoCantidad } from '@/lib/catalogo';
import { normalizarNumero } from '@/lib/compras';
import { TONO_CLASE, contadoEnRonda, contando, lineasDeRonda, nombreRonda } from '@/lib/conteos';
import { erroresDeApi } from '@/lib/formularios';
import { useSesion } from '@/lib/sesion/SesionProvider';

type EstadoLinea = 'GUARDADA' | 'SIN_GUARDAR' | 'GUARDANDO' | 'ERROR';
interface Local {
  cantidad: string;
  series: string[];
  estado: EstadoLinea;
  error?: string;
}
type Vista = 'PENDIENTES' | 'CONTADAS' | 'TODAS';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sumar = (a: string, b: number) => String(Math.max(0, Math.round((Number(normalizarNumero(a) || 0) + b) * 10000) / 10000));

/**
 * RF-11 · Colector de toma física: conteo ciego que guarda línea por línea (así el teórico es el
 * del instante en que se contó). Pensado para tableta o celular en el pasillo (RNF-05).
 */
export function ContarConteo({ id }: { id: string }) {
  const router = useRouter();
  const { usuarioId } = useSesion();
  const conteo = useRecurso(UUID.test(id) ? `/inventario/conteos/${id}` : null, ConteoDetalle);
  const [local, setLocal] = useState<Record<string, Local>>({});
  const [vista, setVista] = useState<Vista>('PENDIENTES');
  // Lo que se está contando no desaparece de «Pendientes» al guardarse: sigue a la vista hasta cambiar de pestaña
  const [tocadas, setTocadas] = useState<ReadonlySet<string>>(new Set());
  const [filtro, setFiltro] = useState('');
  const [codigo, setCodigo] = useState('');
  const [lectura, setLectura] = useState<{ ok: boolean; texto: string; agregar?: { id: string; sku: string } } | null>(null);
  const [terminar, setTerminar] = useState(false);
  const [general, setGeneral] = useState<string | null>(null);
  const escaner = useRef<HTMLInputElement>(null);
  const c = conteo.datos;

  // Lo ya registrado en el servidor es el punto de partida de cada línea
  useEffect(() => {
    if (!c) return;
    setLocal((prev) => {
      const r: Record<string, Local> = {};
      for (const l of lineasDeRonda(c)) {
        const servidor = contadoEnRonda(c.estado, l);
        const p = prev[l.id];
        r[l.id] =
          p && p.estado !== 'GUARDADA'
            ? p
            : { cantidad: servidor ?? '', series: c.estado === 'EN_RECONTEO' ? l.series2 : (l.series1 ?? []), estado: servidor === null ? 'SIN_GUARDAR' : 'GUARDADA' };
      }
      return r;
    });
  }, [c]);

  if (!UUID.test(id) || (conteo.error && !c)) {
    return (
      <div className="mx-auto max-w-xl pt-10">
        <Card icono={<ClipboardCheck size={20} strokeWidth={1.75} />} titulo="Conteo no encontrado" descripcion={conteo.error ?? 'La dirección no corresponde a un conteo.'} />
      </div>
    );
  }
  if (!c) return <Cargando mensaje="Cargando conteo…" />;
  if (!contando(c.estado)) {
    return (
      <div className="mx-auto max-w-xl pt-10">
        <Card icono={<ClipboardCheck size={20} strokeWidth={1.75} />} titulo={`${c.numero} ya no está en conteo`} descripcion="Las rondas de conteo se cerraron.">
          <Link href={`/inventario/conteos/${c.id}`} className="text-[13px] text-nh-primary-bright hover:underline">
            Ver el conteo
          </Link>
        </Card>
      </div>
    );
  }

  const recuento = c.estado === 'EN_RECONTEO';
  const lineas = lineasDeRonda(c);
  const porQuien = (l: LineaConteoCiclico) => (recuento ? l.conteo2Por : (l.conteo1Por ?? null));
  const ajena = (l: LineaConteoCiclico) => {
    const p = porQuien(l);
    return Boolean(p && p.id !== usuarioId) || (recuento && l.conteo1Por?.id === usuarioId);
  };
  const guardadas = lineas.filter((l) => local[l.id]?.estado === 'GUARDADA').length;
  const q = filtro.trim().toLowerCase();
  const visibles = lineas.filter((l) => {
    const e = local[l.id]?.estado;
    if (vista === 'PENDIENTES' && e === 'GUARDADA' && !tocadas.has(l.id)) return false;
    if (vista === 'CONTADAS' && e !== 'GUARDADA') return false;
    return !q || `${l.producto.sku} ${l.producto.nombre} ${l.ubicacion ?? ''}`.toLowerCase().includes(q);
  });

  const fijar = (lineaId: string, cambio: Partial<Local>) => {
    setTocadas((t) => (t.has(lineaId) ? t : new Set(t).add(lineaId)));
    setLocal((x) => ({ ...x, [lineaId]: { ...(x[lineaId] as Local), ...cambio } }));
  };
  const guardar = async (l: LineaConteoCiclico, valor?: Partial<Local>) => {
    const actual = { ...(local[l.id] as Local), ...valor };
    const cantidadBase = l.producto.controlaSerie ? String(actual.series.length) : normalizarNumero(actual.cantidad);
    if (cantidadBase === '') {
      fijar(l.id, { ...actual, estado: 'ERROR', error: 'Escriba la cantidad (0 si no encontró unidades)' });
      return;
    }
    fijar(l.id, { ...actual, estado: 'GUARDANDO', error: undefined });
    try {
      await api(`/inventario/conteos/${c.id}/lineas/${l.id}`, { metodo: 'PUT', cuerpo: { cantidadBase, series: actual.series } });
      fijar(l.id, { ...actual, cantidad: cantidadBase, estado: 'GUARDADA', error: undefined });
    } catch (e) {
      const r = erroresDeApi(e);
      fijar(l.id, { ...actual, estado: 'ERROR', error: r.general ?? Object.values(r.campos)[0] ?? 'No se guardó' });
      if (e instanceof ErrorApi && e.estado === 409) void conteo.recargar();
    }
  };

  const agregarLinea = async (producto: { id: string; sku: string }) => {
    try {
      await api(`/inventario/conteos/${c.id}/lineas`, { metodo: 'POST', cuerpo: { productoId: producto.id }, esquema: LineaConteoCreada });
      setLectura({ ok: true, texto: `${producto.sku} agregado al conteo: regístrelo` });
      setVista('PENDIENTES');
      setTocadas(new Set());
      setFiltro(producto.sku);
      await conteo.recargar();
    } catch (e) {
      setLectura({ ok: false, texto: erroresDeApi(e).general ?? 'No fue posible agregar el producto' });
    }
  };

  const leer = async () => {
    const cod = codigo.trim();
    if (!cod) return;
    setCodigo('');
    try {
      const r = await api(`/catalogo/codigo/${encodeURIComponent(cod)}`, { esquema: LecturaCodigo });
      const l = lineas.find((x) => x.producto.id === r.producto.id);
      if (!l) {
        setLectura(
          recuento
            ? { ok: false, texto: `${r.producto.sku} no está en el reconteo` }
            : { ok: false, texto: `${r.producto.sku} no está en la lista de este conteo`, agregar: { id: r.producto.id, sku: r.producto.sku } },
        );
      } else if (ajena(l)) {
        setLectura({ ok: false, texto: `${l.producto.sku} lo cuenta otra persona en esta ronda` });
      } else if (l.producto.controlaSerie) {
        setFiltro(l.producto.sku);
        setVista('TODAS');
        setLectura({ ok: true, texto: `${l.producto.sku}: escanee cada número de serie en su línea` });
      } else {
        const nueva = sumar(local[l.id]?.cantidad ?? '', Number(r.presentacion.factor));
        setLectura({ ok: true, texto: `${l.producto.sku}: ${formatoCantidad(nueva)} ${l.producto.unidadBase}` });
        await guardar(l, { cantidad: nueva });
      }
    } catch (e) {
      setLectura({ ok: false, texto: e instanceof ErrorApi && e.estado === 404 ? `Código ${cod} no encontrado en el catálogo` : 'No fue posible leer el código' });
    }
    escaner.current?.focus();
  };
  const alTeclear = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    void leer();
  };

  const cerrarRonda = async () => {
    try {
      const r = await api(`/inventario/conteos/${c.id}/terminar`, { metodo: 'POST', esquema: RondaTerminada });
      router.push(`/inventario/conteos/${c.id}?ronda=${r.estado === 'EN_RECONTEO' ? `reconteo-${r.aReconteo}` : 'cerrada'}`);
    } catch (e) {
      throw new Error(erroresDeApi(e).general ?? 'No fue posible cerrar la ronda');
    }
  };
  const sinGuardar = lineas.length - guardadas;

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <Migas
        items={[
          { titulo: 'Inicio', href: '/' },
          { titulo: 'Inventario y Compras', href: '/inventario' },
          { titulo: 'Conteos', href: '/inventario/conteos' },
          { titulo: c.numero, href: `/inventario/conteos/${c.id}` },
          { titulo: recuento ? 'Recontar' : 'Contar' },
        ]}
      />
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-56 flex-1">
          <h1 className="text-xl font-semibold text-nh-strong">
            {recuento ? 'Reconteo' : 'Conteo'} · {c.numero}
          </h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">
            {c.bodega.sucursal} · {c.bodega.nombre} · {c.alcance}
          </p>
        </div>
        <a href={`/imprimir/conteo/${c.id}`} target="_blank" rel="noopener" className="inline-flex">
          <Boton variante="secundario" icono={<Printer size={15} />} tabIndex={-1}>
            Planilla
          </Boton>
        </a>
        <Boton icono={<Check size={15} />} onClick={() => setTerminar(true)}>
          Terminar {nombreRonda(c.estado)}
        </Boton>
      </header>

      <Alerta tono="info" icono={<EyeOff size={15} />}>
        {recuento
          ? 'Reconteo ciego: estos productos superaron la tolerancia. Cuéntelos de nuevo sin ver el primer conteo; debe hacerlo una persona distinta.'
          : 'Conteo ciego: registre lo que encuentra físicamente, incluida la mercancía vendida que espera en custodia. Cada línea se guarda al registrarla.'}
      </Alerta>
      {general && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{general}</Alerta>}

      <div className="rounded-md border border-nh-border bg-nh-surface p-3">
        <div className="flex items-center justify-between text-[12px] text-nh-muted">
          <span>Avance</span>
          <span className="font-mono text-nh-strong">
            {guardadas} / {lineas.length}
          </span>
        </div>
        <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-nh-canvas" role="progressbar" aria-valuemin={0} aria-valuemax={lineas.length} aria-valuenow={guardadas}>
          <div className="h-full rounded-full bg-nh-success transition-all" style={{ width: `${lineas.length ? (guardadas / lineas.length) * 100 : 0}%` }} />
        </div>
      </div>

      <div>
        <label htmlFor="escaner-conteo" className="mb-1.5 block text-[12px] font-medium text-nh-text">
          Escanear código de barras
        </label>
        <div className="relative">
          <ScanBarcode size={18} className="pointer-events-none absolute inset-y-0 left-3 my-auto text-nh-muted" aria-hidden />
          <input
            id="escaner-conteo"
            ref={escaner}
            autoFocus
            value={codigo}
            onChange={(e) => setCodigo(e.target.value)}
            onKeyDown={alTeclear}
            placeholder="Cada lectura suma una unidad o un empaque y se guarda…"
            autoComplete="off"
            spellCheck={false}
            className="h-12 w-full rounded-md border border-nh-border bg-nh-canvas pl-10 pr-3 font-mono text-base text-nh-strong outline-none placeholder:font-sans placeholder:text-sm placeholder:text-nh-muted/70 focus:border-nh-primary-bright focus:ring-1 focus:ring-nh-primary-bright"
          />
        </div>
        {lectura && (
          <p role="status" className={cn('mt-1 flex flex-wrap items-center gap-2 text-[12px]', lectura.ok ? 'text-nh-success' : 'text-nh-warning')}>
            {lectura.texto}
            {lectura.agregar && (
              <button type="button" onClick={() => lectura.agregar && void agregarLinea(lectura.agregar)} className="text-nh-primary-bright underline">
                Agregar al conteo
              </button>
            )}
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="Líneas" className="flex gap-1 rounded-md border border-nh-border bg-nh-surface p-1">
          {(
            [
              ['PENDIENTES', `Pendientes (${sinGuardar})`],
              ['CONTADAS', `Contadas (${guardadas})`],
              ['TODAS', 'Todas'],
            ] as const
          ).map(([v, e]) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={vista === v}
              onClick={() => {
                setVista(v);
                setTocadas(new Set());
              }}
              className={cn('rounded px-2.5 py-1 text-[12px] transition-colors', vista === v ? 'bg-nh-primary text-white' : 'text-nh-muted hover:bg-white/5 hover:text-nh-strong')}
            >
              {e}
            </button>
          ))}
        </div>
        <div className="relative min-w-48 flex-1">
          <label htmlFor="filtro-conteo" className="sr-only">
            Filtrar líneas
          </label>
          <Search size={14} className="pointer-events-none absolute inset-y-0 left-2.5 my-auto text-nh-muted" aria-hidden />
          <input
            id="filtro-conteo"
            value={filtro}
            onChange={(e) => setFiltro(e.target.value)}
            placeholder="SKU, nombre o ubicación…"
            className="h-9 w-full rounded-md border border-nh-border bg-nh-canvas pl-8 pr-3 text-[13px] text-nh-strong outline-none focus:border-nh-primary-bright"
          />
        </div>
      </div>

      <ul className="divide-y divide-nh-border overflow-hidden rounded-md border border-nh-border bg-nh-surface">
        {visibles.map((l) => {
          const v = local[l.id] ?? { cantidad: '', series: [], estado: 'SIN_GUARDAR' as const };
          const bloqueada = ajena(l);
          const quien = porQuien(l);
          return (
            <li key={l.id} className="grid gap-2 px-3 py-3 sm:grid-cols-[minmax(0,1fr)_auto]">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-1.5">
                  {l.ubicacion && <span className="rounded bg-nh-canvas px-1.5 py-0.5 font-mono text-[11px] text-nh-primary-bright">{l.ubicacion}</span>}
                  <span className="font-mono text-[13px] font-semibold text-nh-strong">{l.producto.sku}</span>
                  {l.clase && <Badge tono={TONO_CLASE[l.clase]}>{l.clase}</Badge>}
                  {l.agregada && <Badge tono="primario">Encontrado</Badge>}
                </p>
                <p className="truncate text-[12px] text-nh-muted">{l.producto.nombre}</p>
                {bloqueada && quien && <p className="text-[11px] text-nh-muted">Lo contó {quien.nombre}</p>}
                {bloqueada && !quien && <p className="text-[11px] text-nh-muted">Usted hizo el primer conteo: lo recuenta otra persona</p>}
                {v.estado === 'ERROR' && <p className="text-[12px] text-nh-danger">{v.error}</p>}
              </div>
              {!l.producto.controlaSerie && (
                <div className="flex items-center gap-1">
                  <IconButton etiqueta={`Restar uno a ${l.producto.sku}`} disabled={bloqueada} onClick={() => void guardar(l, { cantidad: sumar(v.cantidad, -1) })} className="size-11 text-nh-muted hover:bg-white/5">
                    <Minus size={16} />
                  </IconButton>
                  <label htmlFor={`cc-${l.id}`} className="sr-only">
                    Cantidad contada de {l.producto.sku} en {l.producto.unidadBase}
                  </label>
                  <input
                    id={`cc-${l.id}`}
                    inputMode="decimal"
                    value={v.cantidad}
                    placeholder="—"
                    disabled={bloqueada}
                    onChange={(e) => fijar(l.id, { cantidad: e.target.value, estado: 'SIN_GUARDAR' })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void guardar(l);
                      }
                    }}
                    onBlur={() => v.estado === 'SIN_GUARDAR' && v.cantidad !== '' && void guardar(l)}
                    className={cn(
                      'h-11 w-28 rounded border bg-nh-canvas px-2 text-right font-mono text-base text-nh-strong outline-none focus:border-nh-primary-bright disabled:opacity-60',
                      v.estado === 'ERROR' ? 'border-nh-danger' : 'border-nh-border',
                    )}
                  />
                  <span className="w-10 text-[11px] text-nh-muted">{l.producto.unidadBase}</span>
                  <IconButton etiqueta={`Sumar uno a ${l.producto.sku}`} disabled={bloqueada} onClick={() => void guardar(l, { cantidad: sumar(v.cantidad, 1) })} className="size-11 text-nh-muted hover:bg-white/5">
                    <Plus size={16} />
                  </IconButton>
                  <EstadoGuardado estado={v.estado} />
                </div>
              )}
              {l.producto.controlaSerie && (
                <div className="space-y-2 sm:col-span-2">
                  <EntradaSeries etiqueta={`Series de ${l.producto.sku} encontradas`} series={v.series} esperadas={null} disabled={bloqueada} onCambiar={(series) => fijar(l.id, { series, estado: 'SIN_GUARDAR' })} />
                  <div className="flex items-center gap-2">
                    <Boton variante="secundario" disabled={bloqueada || v.estado === 'GUARDANDO'} onClick={() => void guardar(l)}>
                      Guardar {v.series.length} serie{v.series.length === 1 ? '' : 's'}
                    </Boton>
                    <EstadoGuardado estado={v.estado} />
                  </div>
                </div>
              )}
            </li>
          );
        })}
        {visibles.length === 0 && (
          <li className="px-3 py-8 text-center text-[13px] text-nh-muted">{vista === 'PENDIENTES' ? 'No quedan productos por contar en esta ronda.' : 'Sin líneas con este filtro.'}</li>
        )}
      </ul>

      {!recuento && (
        <Card icono={<PackagePlus size={20} strokeWidth={1.75} />} titulo="¿Encontró algo que no está en la lista?" descripcion="Agréguelo y cuéntelo: se compara con su saldo en esta bodega.">
          <SelectorProducto etiqueta="Producto encontrado" placeholder="Escanee o busque por SKU o nombre…" excluir={new Set(c.lineasDetalle.map((l) => l.producto.id))} onElegir={(p) => void agregarLinea(p)} />
        </Card>
      )}

      {terminar && (
        <DialogoConfirmacion
          titulo={`Terminar el ${nombreRonda(c.estado)}`}
          textoConfirmar={`Terminar ${nombreRonda(c.estado)}`}
          onConfirmar={async () => {
            setGeneral(null);
            await cerrarRonda();
          }}
          onCancelar={() => setTerminar(false)}
        >
          <p>
            {recuento
              ? 'El reconteo de cada producto queda como su conteo final y el conteo pasa a aprobación de gerencia.'
              : 'El sistema compara cada producto con su saldo: lo que supere la tolerancia pasa a reconteo por otra persona; lo demás queda listo para aprobación.'}
          </p>
          {sinGuardar > 0 && <p className="mt-2 text-nh-warning">Hay {sinGuardar} producto{sinGuardar === 1 ? '' : 's'} sin registrar. Registre 0 en los que no encontró.</p>}
        </DialogoConfirmacion>
      )}
    </div>
  );
}

function EstadoGuardado({ estado }: { estado: EstadoLinea }) {
  if (estado === 'GUARDANDO') return <Loader2 size={16} className="animate-spin text-nh-muted" aria-label="Guardando" />;
  if (estado === 'GUARDADA') return <CheckCircle2 size={16} className="text-nh-success" aria-label="Guardado" />;
  if (estado === 'ERROR') return <AlertTriangle size={16} className="text-nh-danger" aria-label="No se guardó" />;
  return <span className="inline-block size-4" aria-hidden />;
}