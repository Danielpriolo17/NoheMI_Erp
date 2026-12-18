'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, ClipboardList, Filter, Scissors, Siren, X } from 'lucide-react';
import { AlcanceConteo, type ClaseAbc, ConteoCreado, ListaBodegas, MaestrosCatalogo, NOMBRES_CLASE_ABC, VistaPreviaConteo } from '@nohemi/contracts';
import { Alerta, Badge, Boton, Campo, Card, Casilla, IconButton, KpiRow, Selector, cn } from '@nohemi/ui';
import { SelectorProducto } from '@/components/catalogo/SelectorProducto';
import { DialogoConfirmacion } from '@/components/comun/DialogoConfirmacion';
import { Migas } from '@/components/comun/Migas';
import { useDiferido } from '@/hooks/useDiferido';
import { useRecurso } from '@/hooks/useRecurso';
import { api } from '@/lib/api';
import { TONO_CLASE } from '@/lib/conteos';
import { formatoEntero } from '@/lib/formato';
import { erroresDeApi, erroresPorCampo } from '@/lib/formularios';

interface ProductoElegido {
  id: string;
  sku: string;
  nombre: string;
}

/**
 * RF-11 · Programa un conteo cíclico: el alcance (bodega, clase ABC, categoría, pasillo o
 * productos puntuales) y el corte, que congela el saldo teórico en el instante de iniciar.
 */
export function FormConteo() {
  const router = useRouter();
  const bodegas = useRecurso('/inventario/bodegas', ListaBodegas);
  const maestros = useRecurso('/catalogo/maestros', MaestrosCatalogo);
  const fisicas = (bodegas.datos ?? []).filter((b) => !b.esVirtual);
  const categorias = (maestros.datos?.categorias ?? []).filter((c) => c.estado === 'ACTIVO');

  const [bodegaId, setBodegaId] = useState('');
  const [clases, setClases] = useState<ClaseAbc[]>([]);
  const [categoriaIds, setCategoriaIds] = useState<string[]>([]);
  const [buscarCategoria, setBuscarCategoria] = useState('');
  const [pasillos, setPasillos] = useState('');
  const [productos, setProductos] = useState<ProductoElegido[]>([]);
  const [soloVencidos, setSoloVencidos] = useState(false);
  const [maximo, setMaximo] = useState('100');
  const [urgente, setUrgente] = useState(false);
  const [previa, setPrevia] = useState<VistaPreviaConteo | null>(null);
  const [errorPrevia, setErrorPrevia] = useState<string | null>(null);
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [confirmar, setConfirmar] = useState(false);

  useEffect(() => {
    if (!bodegaId && fisicas.length > 0) setBodegaId(fisicas.find((b) => b.tipo === 'ALMACEN')?.id ?? fisicas[0]?.id ?? '');
  }, [bodegaId, fisicas]);

  const cuerpo = useMemo(
    () => ({
      bodegaId,
      clases,
      categoriaIds,
      pasillos: pasillos
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean),
      productoIds: productos.map((p) => p.id),
      soloVencidos,
      maxProductos: maximo,
      urgente,
    }),
    [bodegaId, clases, categoriaIds, pasillos, productos, soloVencidos, maximo, urgente],
  );
  const diferido = useDiferido(JSON.stringify(cuerpo));

  // Vista previa en vivo: cuántos productos entrarían con este alcance
  useEffect(() => {
    const datos = AlcanceConteo.safeParse(JSON.parse(diferido));
    if (!datos.success) {
      setPrevia(null);
      return;
    }
    let vigente = true;
    api('/inventario/conteos/vista-previa', { metodo: 'POST', cuerpo: datos.data, esquema: VistaPreviaConteo })
      .then((r) => vigente && (setPrevia(r), setErrorPrevia(null)))
      .catch((e) => vigente && (setPrevia(null), setErrorPrevia(erroresDeApi(e).general ?? 'No fue posible calcular el alcance')));
    return () => {
      vigente = false;
    };
  }, [diferido]);

  // Las elegidas siempre a la vista; las demás, las que coinciden con la búsqueda (o las de primer nivel)
  const termino = buscarCategoria.trim().toLowerCase();
  const categoriasVisibles = [
    ...categorias.filter((c) => categoriaIds.includes(c.id)),
    ...categorias
      .filter((c) => !categoriaIds.includes(c.id) && (termino ? `${c.ruta} ${c.codigo}`.toLowerCase().includes(termino) : c.nivel === 1))
      .slice(0, 24),
  ];

  const alternar = <T,>(lista: T[], v: T) => (lista.includes(v) ? lista.filter((x) => x !== v) : [...lista, v]);

  const revisar = () => {
    const d = AlcanceConteo.safeParse(cuerpo);
    if (!d.success) {
      setErrores(erroresPorCampo(d.error.issues));
      return;
    }
    setErrores({});
    setConfirmar(true);
  };
  const iniciar = async () => {
    const d = AlcanceConteo.safeParse(cuerpo);
    if (!d.success) return;
    try {
      const r = await api('/inventario/conteos', { metodo: 'POST', cuerpo: d.data, esquema: ConteoCreado });
      router.push(`/inventario/conteos/${r.id}?creado=1`);
    } catch (e) {
      const r = erroresDeApi(e);
      setErrores(r.campos);
      throw new Error(r.general ?? 'Revise el alcance');
    }
  };
  const bodega = fisicas.find((b) => b.id === bodegaId);

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Inventario y Compras', href: '/inventario' }, { titulo: 'Conteos cíclicos', href: '/inventario/conteos' }, { titulo: 'Nuevo' }]} />
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-64 flex-1">
          <h1 className="text-xl font-semibold text-nh-strong">Nuevo conteo cíclico</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">El corte congela el saldo del sistema al iniciar. La ferretería sigue operando: cada producto se compara con su saldo del momento en que se cuenta (RF-11).</p>
        </div>
        <Boton icono={<Scissors size={15} />} onClick={revisar} disabled={!previa?.productos}>
          Iniciar conteo
        </Boton>
      </header>

      <Card icono={<Filter size={20} strokeWidth={1.75} />} titulo="Alcance" descripcion="Sin filtros entra todo lo que tiene saldo o ubicación en la bodega. Primero los productos que llevan más tiempo sin contarse.">
        <div className="grid gap-4 md:grid-cols-2">
          <Selector
            etiqueta="Bodega"
            value={bodegaId}
            vacia="Seleccione…"
            error={errores.bodegaId}
            onChange={(e) => setBodegaId(e.target.value)}
            opciones={fisicas.map((b) => ({ valor: b.id, etiqueta: `${b.sucursal} · ${b.nombre} (${b.codigo})` }))}
          />
          <Campo etiqueta="Máximo de productos" inputMode="numeric" value={maximo} error={errores.maxProductos} onChange={(e) => setMaximo(e.target.value.replace(/\D/g, ''))} ayuda="Lo que el equipo cuenta en una jornada sin detener la operación." />
          <fieldset className="space-y-2">
            <legend className="mb-1.5 text-[12px] font-medium text-nh-text">Clasificación ABC</legend>
            {(['A', 'B', 'C'] as const).map((c) => (
              <Casilla key={c} etiqueta={NOMBRES_CLASE_ABC[c]} checked={clases.includes(c)} onChange={() => setClases((x) => alternar(x, c))} />
            ))}
          </fieldset>
          <div className="space-y-3">
            <Campo etiqueta="Pasillos" value={pasillos} placeholder="P01, P02" onChange={(e) => setPasillos(e.target.value.toUpperCase())} ayuda="Separados por coma, según las ubicaciones de la bodega." />
            <Casilla
              etiqueta="Solo los que ya toca contar"
              descripcion="Según la frecuencia de su clase: A cada 30 días, B cada 90, C cada 180."
              checked={soloVencidos}
              onChange={(e) => setSoloVencidos(e.target.checked)}
            />
          </div>
          <div className="space-y-2 md:col-span-2">
            <label htmlFor="buscar-categoria" className="block text-[12px] font-medium text-nh-text">
              Categorías (incluye sus subcategorías)
            </label>
            <input
              id="buscar-categoria"
              value={buscarCategoria}
              onChange={(e) => setBuscarCategoria(e.target.value)}
              placeholder="Buscar categoría por nombre o código…"
              autoComplete="off"
              className="h-9 w-full rounded-md border border-nh-border bg-nh-canvas px-3 text-[13px] text-nh-strong outline-none placeholder:text-nh-muted/70 focus:border-nh-primary-bright"
            />
            <div className="flex flex-wrap gap-1.5">
              {categoriasVisibles.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={categoriaIds.includes(c.id)}
                  onClick={() => setCategoriaIds((x) => alternar(x, c.id))}
                  className={cn(
                    'rounded border px-2 py-0.5 text-[12px] transition-colors',
                    categoriaIds.includes(c.id) ? 'border-nh-primary-bright bg-nh-primary/20 text-nh-strong' : 'border-nh-border text-nh-muted hover:text-nh-strong',
                  )}
                >
                  {c.ruta}
                </button>
              ))}
              {maestros.datos && categoriasVisibles.length === 0 && <span className="text-[12px] text-nh-muted">{buscarCategoria ? 'Ninguna categoría coincide.' : 'Sin categorías activas.'}</span>}
            </div>
          </div>
        </div>
      </Card>

      <Card icono={<Siren size={20} strokeWidth={1.75} />} titulo="Productos puntuales" descripcion="Para verificar productos específicos, por ejemplo un stock fantasma reportado en despacho (CB-02).">
        <div className="space-y-3">
          <SelectorProducto
            etiqueta="Agregar producto"
            placeholder="Escanee o busque por SKU o nombre…"
            excluir={new Set(productos.map((p) => p.id))}
            onElegir={(p) => setProductos((x) => [...x, { id: p.id, sku: p.sku, nombre: p.nombre }])}
          />
          {errores.productoIds && <p className="text-[12px] text-nh-danger">{errores.productoIds}</p>}
          {productos.length > 0 && (
            <ul className="flex flex-wrap gap-1.5">
              {productos.map((p) => (
                <li key={p.id} className="flex items-center gap-1 rounded border border-nh-border bg-nh-canvas py-0.5 pl-2 pr-0.5 text-[12px]">
                  <span className="font-mono font-semibold text-nh-strong">{p.sku}</span>
                  <IconButton etiqueta={`Quitar ${p.sku}`} onClick={() => setProductos((x) => x.filter((y) => y.id !== p.id))} className="size-6 text-nh-muted hover:bg-white/5">
                    <X size={12} />
                  </IconButton>
                </li>
              ))}
            </ul>
          )}
          <Casilla
            etiqueta="Conteo urgente"
            descripcion="Se lista primero en la bandeja de conteos y, al aprobarse, desbloquea la venta de los productos bloqueados por stock fantasma."
            checked={urgente}
            onChange={(e) => setUrgente(e.target.checked)}
          />
        </div>
      </Card>

      <Card icono={<ClipboardList size={20} strokeWidth={1.75} />} titulo="Entrarían al conteo">
        {errorPrevia && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{errorPrevia}</Alerta>}
        {previa && (
          <div className="space-y-3">
            <KpiRow
              items={[
                { etiqueta: 'Productos', valor: formatoEntero(previa.productos) },
                { etiqueta: 'Clase A', valor: formatoEntero(previa.porClase.A) },
                { etiqueta: 'Clase B', valor: formatoEntero(previa.porClase.B) },
                { etiqueta: 'Clase C', valor: formatoEntero(previa.porClase.C) },
              ]}
            />
            {previa.enOtroConteo > 0 && (
              <p className="text-[12px] text-nh-muted">
                <Badge tono="neutro">{previa.enOtroConteo}</Badge> ya están en otro conteo abierto de esta bodega y no se incluyen.
              </p>
            )}
            {previa.fueraDelMaximo > 0 && (
              <p className="text-[12px] text-nh-muted">
                <Badge tono="alerta">{previa.fueraDelMaximo}</Badge> cumplen el alcance pero superan el máximo: quedan para el siguiente conteo.
              </p>
            )}
            {previa.productos === 0 && <p className="text-[13px] text-nh-muted">Ningún producto cumple este alcance.</p>}
          </div>
        )}
      </Card>

      {confirmar && previa && (
        <DialogoConfirmacion titulo="Iniciar el conteo" textoConfirmar="Hacer el corte" onConfirmar={iniciar} onCancelar={() => setConfirmar(false)}>
          <p>
            Se congela ahora el saldo de <strong className="text-nh-strong">{formatoEntero(previa.productos)} productos</strong> de {bodega?.nombre}. El equipo cuenta a ciegas desde el
            colector o la planilla.
          </p>
          {urgente && (
            <p className="mt-2">
              <Badge tono={TONO_CLASE.A}>Urgente</Badge> aparecerá de primero en la bandeja.
            </p>
          )}
        </DialogoConfirmacion>
      )}
    </div>
  );
}