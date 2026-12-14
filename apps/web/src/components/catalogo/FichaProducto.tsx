'use client';

import { type FormEvent, type ReactNode, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Barcode, Boxes, CheckCircle2, FileText, Info, Layers, Ruler, Save, Tags, Weight } from 'lucide-react';
import { EdicionProducto, type EstadoProducto, IdCreado, type MaestrosCatalogo, NuevoProducto, type ProductoDetalle } from '@nohemi/contracts';
import { Alerta, AreaTexto, Badge, Boton, Campo, Card, Casilla, Kbd, Selector, cn } from '@nohemi/ui';
import { Migas } from '@/components/comun/Migas';
import { useAtajos } from '@/hooks/UseAtajos';
import { ErrorApi, api } from '@/lib/api';
import { etiquetaCombo } from '@/lib/atajos';
import { ESTADOS_PRODUCTO, decimalParaEditar, formatoPorcentaje, normalizarDecimal, rutaProducto } from '@/lib/catalogo';
import { formatoPesos } from '@/lib/formato';
import { erroresDeApi, erroresPorCampo } from '@/lib/formularios';
import { useSesion } from '@/lib/sesion/SesionProvider';
import { ExistenciasCard } from '@/components/inventario/ExistenciasCard';
import { ParametrosStockCard } from '@/components/inventario/ParametrosStockCard';
import { DisponibilidadKitCard } from './DisponibilidadKitCard';
import { EditorAtributos, type FilaAtributo, atributosDeFilas, erroresAtributos } from './EditorAtributos';
import { EditorComponentes, type FilaComponente } from './EditorComponentes';
import { EditorPresentaciones, type FilaPresentacion, claveNueva } from './EditorPresentaciones';
import { PanelRelaciones } from './PanelRelaciones';

interface Props {
  /** null = producto nuevo. */
  producto: ProductoDetalle | null;
  maestros: MaestrosCatalogo;
  /** Tras guardar una edición: recarga la ficha desde el servidor y muestra el aviso. */
  onGuardado?: () => Promise<void>;
  /** Descarta los cambios y carga la versión vigente (conflicto de edición). */
  onRecargar?: () => Promise<void>;
  /** Mensaje de éxito a mostrar al abrir (producto recién creado). */
  avisoInicial?: string | null;
}

const fecha = new Intl.DateTimeFormat('es-CO', { dateStyle: 'short', timeStyle: 'short' });

const inicial = (p: ProductoDetalle | null) => ({
  sku: p?.sku ?? '',
  nombre: p?.nombre ?? '',
  descripcion: p?.descripcion ?? '',
  referenciaFabricante: p?.referenciaFabricante ?? '',
  marcaId: p?.marca?.id ?? '',
  categoriaId: p?.categoria.id ?? '',
  impuestoId: p?.impuesto?.id ?? '',
  unidadBaseId: p?.unidadBase.id ?? '',
  estado: (p?.estado ?? 'ACTIVO') as EstadoProducto,
  controlaSerie: p?.controlaSerie ?? false,
  esKit: p?.esKit ?? false,
  componentes: (p?.componentes ?? []).map<FilaComponente>((c) => ({ producto: c.producto, cantidad: c.cantidad })),
  garantiaDias: String(p?.garantiaDias ?? 0),
  pesoKgBase: p ? decimalParaEditar(p.pesoKgBase) : '',
  volumenM3Base: p ? decimalParaEditar(p.volumenM3Base) : '',
  atributos: Object.entries(p?.atributos ?? {}).map<FilaAtributo>(([nombre, valor]) => ({ clave: claveNueva(), nombre, valor })),
  presentaciones: (p?.presentaciones ?? [])
    .slice()
    .sort((a, b) => Number(b.esBase) - Number(a.esBase) || Number(a.factor) - Number(b.factor))
    .map<FilaPresentacion>((x) => ({
      clave: x.id,
      id: x.id,
      unidadId: x.unidad.id,
      factor: x.factor,
      esCompra: x.esCompra,
      esVenta: x.esVenta,
      predeterminadaVenta: x.predeterminadaVenta,
      estado: x.estado,
      codigos: x.codigos.map((c) => c.codigo),
      esBase: x.esBase,
      enUso: x.enUso,
    })),
});

type Valores = ReturnType<typeof inicial>;

function Seccion({ icono, titulo, descripcion, children, extra }: { icono: ReactNode; titulo: string; descripcion?: string; children: ReactNode; extra?: ReactNode }) {
  return (
    <Card icono={icono} titulo={titulo} descripcion={descripcion} extra={extra}>
      {children}
    </Card>
  );
}

/** RF-05 / RF-06 · Ficha de producto: alta, edición (con bloqueo optimista) o consulta. */
export function FichaProducto({ producto, maestros, onGuardado, onRecargar, avisoInicial = null }: Props) {
  const router = useRouter();
  const { tienePermiso, alcance } = useSesion();
  const nuevo = producto === null;
  const [v, setV] = useState<Valores>(() => inicial(producto));
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [conflicto, setConflicto] = useState(false);
  const [exito, setExito] = useState<string | null>(avisoInicial);
  const [enviando, setEnviando] = useState(false);

  const puedeGuardar = nuevo ? tienePermiso('catalogo:crear') : tienePermiso('catalogo:editar');
  const soloLogistica = !nuevo && alcance('catalogo:editar') === 'PROPIO';
  const bloqueadoComercial = !puedeGuardar || soloLogistica;
  const bloqueadoLogistica = !puedeGuardar;

  const original = useMemo(() => JSON.stringify(inicial(producto), (k, x: unknown) => (k === 'clave' ? undefined : x)), [producto]);
  const modificado = JSON.stringify(v, (k, x: unknown) => (k === 'clave' ? undefined : x)) !== original;

  // Avisa antes de abandonar la página con cambios sin guardar
  useEffect(() => {
    if (!modificado || !puedeGuardar) return;
    const avisar = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', avisar);
    return () => window.removeEventListener('beforeunload', avisar);
  }, [modificado, puedeGuardar]);

  const unidadBase = maestros.unidades.find((u) => u.id === v.unidadBaseId);
  // Un kit se vende completo: su unidad base no admite decimales
  const unidadesBase = v.esKit ? maestros.unidades.filter((u) => u.decimales === 0) : maestros.unidades;
  const categoria = maestros.categorias.find((c) => c.id === v.categoriaId);
  const categorias = maestros.categorias.filter((c) => c.estado === 'ACTIVO' || c.id === producto?.categoria.id);
  const marcas = maestros.marcas.filter((m) => m.estado === 'ACTIVO' || m.id === producto?.marca?.id);

  const fijar = <K extends keyof Valores>(k: K, valor: Valores[K]) => {
    setV((x) => ({ ...x, [k]: valor }));
    setErrores((x) => Object.fromEntries(Object.entries(x).filter(([c]) => c !== k && !c.startsWith(`${String(k)}.`))));
    setExito(null);
  };
  const texto = (k: 'sku' | 'nombre' | 'referenciaFabricante' | 'garantiaDias') => ({
    value: v[k],
    error: errores[k],
    onChange: (e: { target: { value: string } }) => fijar(k, e.target.value),
  });

  /** La unidad base define la presentación base (factor 1), que siempre existe. */
  const elegirUnidadBase = (id: string) => {
    setV((x) => {
      const resto = x.presentaciones.filter((p) => !p.esBase && p.unidadId !== id);
      const base: FilaPresentacion = {
        clave: 'base',
        unidadId: id,
        factor: '1',
        esCompra: !x.esKit,
        esVenta: true,
        predeterminadaVenta: !resto.some((p) => p.predeterminadaVenta),
        estado: 'ACTIVO',
        codigos: x.presentaciones.find((p) => p.esBase)?.codigos ?? [],
        esBase: true,
        enUso: false,
      };
      return { ...x, unidadBaseId: id, presentaciones: id ? [base, ...resto] : [] };
    });
    setErrores((x) => Object.fromEntries(Object.entries(x).filter(([c]) => c !== 'unidadBaseId' && !c.startsWith('presentaciones'))));
  };

  /** RF-07 · Un kit no se compra ni controla serie, y su unidad base es entera. */
  const marcarKit = (esKit: boolean) => {
    setV((x) => {
      const enteraActual = maestros.unidades.find((u) => u.id === x.unidadBaseId)?.decimales === 0;
      return {
        ...x,
        esKit,
        controlaSerie: esKit ? false : x.controlaSerie,
        componentes: esKit ? x.componentes : [],
        presentaciones: esKit && !enteraActual ? [] : x.presentaciones.map((p) => (esKit ? { ...p, esCompra: false } : p)),
        unidadBaseId: esKit && !enteraActual ? '' : x.unidadBaseId,
      };
    });
    setErrores({});
  };

  const cuerpo = () => ({
    nombre: v.nombre,
    descripcion: v.descripcion.trim() || null,
    referenciaFabricante: v.referenciaFabricante.trim() || null,
    marcaId: v.marcaId || null,
    categoriaId: v.categoriaId,
    impuestoId: v.impuestoId,
    atributos: atributosDeFilas(v.atributos),
    controlaSerie: v.controlaSerie,
    garantiaDias: v.garantiaDias || '0',
    pesoKgBase: normalizarDecimal(v.pesoKgBase) || '0',
    volumenM3Base: normalizarDecimal(v.volumenM3Base) || '0',
    presentaciones: v.presentaciones.map((p) => ({
      ...(p.id ? { id: p.id } : {}),
      unidadId: p.unidadId,
      factor: p.esBase ? '1' : p.factor,
      esCompra: p.esCompra,
      esVenta: p.esVenta,
      predeterminadaVenta: p.predeterminadaVenta,
      estado: p.estado,
      codigos: [...p.codigos],
    })),
    componentes: v.componentes.map((c) => ({ productoId: c.producto.id, cantidad: c.cantidad })),
  });

  const guardar = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!puedeGuardar || enviando) return;
    setGeneral(null);
    setExito(null);
    setConflicto(false);
    const locales = erroresAtributos(v.atributos);
    const datos = producto
      ? EdicionProducto.safeParse({ ...cuerpo(), version: producto.version, estado: v.estado })
      : NuevoProducto.safeParse({ ...cuerpo(), sku: v.sku, unidadBaseId: v.unidadBaseId, esKit: v.esKit });
    if (!datos.success || Object.keys(locales).length > 0) {
      setErrores({ ...(datos.success ? {} : erroresPorCampo(datos.error.issues)), ...locales });
      setGeneral('Revise los campos marcados.');
      return;
    }
    setEnviando(true);
    try {
      if (producto) {
        await api(`/catalogo/productos/${producto.id}`, { metodo: 'PUT', cuerpo: datos.data });
        // La ficha se vuelve a montar con la nueva versión
        await onGuardado?.();
      } else {
        const r = await api('/catalogo/productos', { metodo: 'POST', cuerpo: datos.data, esquema: IdCreado });
        router.replace(`${rutaProducto(r.id)}?creado=1`);
        return;
      }
    } catch (err) {
      if (err instanceof ErrorApi && err.codigo === 'VERSION_DESACTUALIZADA') setConflicto(true);
      else {
        const r = erroresDeApi(err);
        setErrores(r.campos);
        setGeneral(r.general ?? 'Revise los campos marcados.');
      }
    }
    setEnviando(false);
  };

  useAtajos({ 'ctrl+s': () => void guardar() }, puedeGuardar);

  const titulo = nuevo ? 'Nuevo producto' : producto.nombre;
  const estadoActual = ESTADOS_PRODUCTO[producto?.estado ?? 'ACTIVO'];

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <Migas
        items={[
          { titulo: 'Inicio', href: '/' },
          { titulo: 'Inventario y Compras', href: '/inventario' },
          { titulo: 'Catálogo de productos', href: '/inventario/productos' },
          { titulo: nuevo ? 'Nuevo producto' : producto.sku },
        ]}
      />

      <header className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {!nuevo && <span className="font-mono text-sm font-semibold text-nh-primary-bright">{producto.sku}</span>}
            {!nuevo && <Badge tono={estadoActual.tono}>{estadoActual.etiqueta}</Badge>}
            {modificado && puedeGuardar && <Badge tono="alerta">Sin guardar</Badge>}
          </div>
          <h1 className="mt-0.5 truncate text-xl font-semibold text-nh-strong">{titulo}</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">
            {nuevo ? 'Identificación, clasificación fiscal, presentaciones de compra y venta y códigos de barras (RF-05, RF-06).' : categoria?.ruta}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!nuevo && (
            <Link href={`/inventario/etiquetas?producto=${producto.id}`} className="inline-flex">
              <Boton variante="secundario" icono={<Barcode size={15} />} tabIndex={-1}>
                Etiquetas
              </Boton>
            </Link>
          )}
          <Link href="/inventario/productos" className="inline-flex">
            <Boton variante="secundario" tabIndex={-1}>
              {puedeGuardar ? 'Cancelar' : 'Volver'}
            </Boton>
          </Link>
          {puedeGuardar && (
            <Boton type="submit" form="form-producto" icono={<Save size={15} />} cargando={enviando} disabled={!nuevo && !modificado}>
              {nuevo ? 'Registrar producto' : 'Guardar cambios'}
              <Kbd className="ml-1 hidden border-white/30 bg-white/10 text-white sm:inline-flex">{etiquetaCombo('ctrl+s')}</Kbd>
            </Boton>
          )}
        </div>
      </header>

      {conflicto && (
        <Alerta tono="alerta" icono={<AlertTriangle size={15} />}>
          Otro usuario modificó este producto mientras usted lo editaba. Cargue la versión actual y vuelva a aplicar sus cambios.{' '}
          <button type="button" className="font-medium underline" onClick={() => void onRecargar?.()}>
            Cargar la versión actual
          </button>
        </Alerta>
      )}
      {general && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{general}</Alerta>}
      {exito && <Alerta tono="exito" icono={<CheckCircle2 size={15} />}>{exito}</Alerta>}
      {soloLogistica && (
        <Alerta tono="info" icono={<Info size={15} />}>
          Su rol solo modifica datos logísticos: códigos de barras, peso y volumen. El resto de la ficha es de consulta.
        </Alerta>
      )}
      {!puedeGuardar && !nuevo && (
        <Alerta tono="info" icono={<Info size={15} />}>
          Ficha en modo consulta: su rol no tiene permiso para modificar productos.
        </Alerta>
      )}

      <form id="form-producto" onSubmit={(e) => void guardar(e)} noValidate className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-5">
          <Seccion icono={<FileText size={20} strokeWidth={1.75} />} titulo="Identificación" descripcion="El SKU y la unidad base no cambian después de creados.">
            <div className="grid gap-4 sm:grid-cols-2">
              {nuevo ? (
                <Campo etiqueta="SKU" placeholder="CAB-ENC-312" maxLength={40} className="[&_input]:font-mono [&_input]:uppercase" autoFocus ayuda="Letras, números, punto, guion o guion bajo." {...texto('sku')} />
              ) : (
                <Campo etiqueta="SKU" value={producto.sku} disabled className="[&_input]:font-mono" />
              )}
              <Campo etiqueta="Referencia del fabricante" placeholder="CE-312" maxLength={80} disabled={bloqueadoComercial} {...texto('referenciaFabricante')} />
              <Campo etiqueta="Nombre" placeholder="Cable encauchetado 3x12 AWG" maxLength={200} className="sm:col-span-2" disabled={bloqueadoComercial} {...texto('nombre')} />
              <AreaTexto
                etiqueta="Descripción (opcional)"
                className="sm:col-span-2"
                maxLength={2000}
                value={v.descripcion}
                error={errores.descripcion}
                disabled={bloqueadoComercial}
                onChange={(e) => fijar('descripcion', e.target.value)}
              />
            </div>
          </Seccion>

          <Seccion icono={<Tags size={20} strokeWidth={1.75} />} titulo="Clasificación e impuestos" descripcion="La categoría define topes de merma, margen mínimo y tolerancia de conteo.">
            <div className="grid gap-4 sm:grid-cols-2">
              <Selector
                etiqueta="Categoría"
                vacia="Seleccione…"
                opciones={categorias.map((c) => ({ valor: c.id, etiqueta: c.ruta }))}
                value={v.categoriaId}
                error={errores.categoriaId}
                disabled={bloqueadoComercial}
                ayuda={categoria && `Margen mínimo ${formatoPorcentaje(categoria.margenMinimoPct)} · merma de corte ${formatoPorcentaje(categoria.topeMermaPct)}`}
                onChange={(e) => fijar('categoriaId', e.target.value)}
              />
              <Selector
                etiqueta="Marca"
                vacia="Sin marca"
                opciones={marcas.map((m) => ({ valor: m.id, etiqueta: m.nombre }))}
                value={v.marcaId}
                error={errores.marcaId}
                disabled={bloqueadoComercial}
                onChange={(e) => fijar('marcaId', e.target.value)}
              />
              <Selector
                etiqueta="Impuesto (IVA)"
                vacia="Seleccione…"
                opciones={maestros.impuestos.map((i) => ({ valor: i.id, etiqueta: i.nombre }))}
                value={v.impuestoId}
                error={errores.impuestoId}
                disabled={bloqueadoComercial}
                onChange={(e) => fijar('impuestoId', e.target.value)}
              />
              {!nuevo && (
                <Selector
                  etiqueta="Estado"
                  opciones={[
                    { valor: 'ACTIVO', etiqueta: 'Activo' },
                    { valor: 'DESCONTINUADO', etiqueta: 'Descontinuado (se vende hasta agotar)' },
                    { valor: 'INACTIVO', etiqueta: 'Inactivo (no se compra ni se vende)' },
                  ]}
                  value={v.estado}
                  error={errores.estado}
                  disabled={bloqueadoComercial}
                  onChange={(e) => fijar('estado', e.target.value as EstadoProducto)}
                />
              )}
              <Campo etiqueta="Garantía (días)" inputMode="numeric" maxLength={4} disabled={bloqueadoComercial} {...texto('garantiaDias')} />
              <Casilla
                etiqueta="Controla número de serie"
                descripcion={v.esKit ? 'Un kit no controla serie: la controlan sus componentes.' : 'Cada unidad se registra con su serial al comprar y al vender (herramienta eléctrica, equipos).'}
                className="self-center"
                checked={v.controlaSerie}
                error={errores.controlaSerie}
                disabled={bloqueadoComercial || v.esKit}
                onChange={(e) => fijar('controlaSerie', e.target.checked)}
              />
              <Casilla
                etiqueta="Es un kit o combo"
                descripcion={
                  nuevo
                    ? 'Agrupa varios productos que se venden juntos; no tiene existencias propias (RF-07). No se puede cambiar después.'
                    : v.esKit
                      ? 'Se vende como un paquete y descuenta las existencias de sus componentes.'
                      : 'Producto individual con existencias propias.'
                }
                className="sm:col-span-2"
                checked={v.esKit}
                disabled={!nuevo || bloqueadoComercial}
                onChange={(e) => marcarKit(e.target.checked)}
              />
            </div>
          </Seccion>

          <Seccion icono={<Ruler size={20} strokeWidth={1.75} />} titulo="Especificaciones técnicas" descripcion="Se buscan como texto: «tubo 1/2 presión», «cable 12 awg».">
            <EditorAtributos filas={v.atributos} errores={errores} disabled={bloqueadoComercial} onCambiar={(filas) => fijar('atributos', filas)} />
          </Seccion>

          {v.esKit && (
            <Seccion
              icono={<Layers size={20} strokeWidth={1.75} />}
              titulo="Componentes del kit"
              descripcion="Cantidad de cada producto por kit, en su unidad base. Al facturar, el kit descuenta cada componente del Kardex."
            >
              <EditorComponentes
                filas={v.componentes}
                errores={errores}
                kitId={producto?.id ?? null}
                disabled={bloqueadoComercial}
                onCambiar={(filas) => fijar('componentes', filas)}
              />
            </Seccion>
          )}

          <Seccion
            icono={<Boxes size={20} strokeWidth={1.75} />}
            titulo="Unidad base y presentaciones"
            descripcion="El inventario se lleva en la unidad base; cada presentación indica cuántas unidades base contiene (1 ROLLO = 100 M)."
          >
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                {nuevo ? (
                  <Selector
                    etiqueta="Unidad base del inventario"
                    vacia="Seleccione…"
                    opciones={unidadesBase.map((u) => ({ valor: u.id, etiqueta: `${u.codigo} · ${u.nombre}` }))}
                    value={v.unidadBaseId}
                    error={errores.unidadBaseId}
                    ayuda={v.esKit ? 'Un kit se vende completo: solo unidades enteras (UND, JGO…).' : undefined}
                    onChange={(e) => elegirUnidadBase(e.target.value)}
                  />
                ) : (
                  <Campo etiqueta="Unidad base del inventario" value={`${producto.unidadBase.codigo} · ${producto.unidadBase.nombre}`} disabled />
                )}
              </div>
              <EditorPresentaciones
                filas={v.presentaciones}
                unidades={maestros.unidades}
                unidadBase={unidadBase}
                pesoKgBase={normalizarDecimal(v.pesoKgBase)}
                errores={errores}
                bloqueadoComercial={bloqueadoComercial}
                bloqueadoCodigos={bloqueadoLogistica}
                esKit={v.esKit}
                onCambiar={(filas) => fijar('presentaciones', filas)}
              />
            </div>
          </Seccion>
        </div>

        <aside className="space-y-5 xl:sticky xl:top-4">
          <Seccion
            icono={<Weight size={20} strokeWidth={1.75} />}
            titulo="Logística"
            descripcion={
              v.esKit
                ? 'Suma de los componentes: se recalcula al guardar.'
                : `Por ${unidadBase ? `1 ${unidadBase.codigo}` : 'unidad base'}: alimenta la capacidad de los vehículos de despacho.`
            }
          >
            <div className="space-y-4">
              <Campo
                etiqueta="Peso (kg)"
                inputMode="decimal"
                placeholder="0"
                value={v.pesoKgBase}
                error={errores.pesoKgBase}
                disabled={bloqueadoLogistica || v.esKit}
                onChange={(e) => fijar('pesoKgBase', e.target.value)}
                className="[&_input]:text-right [&_input]:font-mono"
              />
              <Campo
                etiqueta="Volumen (m³)"
                inputMode="decimal"
                placeholder="0"
                value={v.volumenM3Base}
                error={errores.volumenM3Base}
                disabled={bloqueadoLogistica || v.esKit}
                onChange={(e) => fijar('volumenM3Base', e.target.value)}
                className="[&_input]:text-right [&_input]:font-mono"
              />
            </div>
          </Seccion>

          {!nuevo && !producto.esKit && <ExistenciasCard productoId={producto.id} unidadBase={producto.unidadBase.codigo} />}
          {!nuevo && !producto.esKit && <ParametrosStockCard productoId={producto.id} />}
          {!nuevo && producto.esKit && <DisponibilidadKitCard kitId={producto.id} />}
          {!nuevo && producto.usadoEnKits.length > 0 && (
            <Card icono={<Layers size={20} strokeWidth={1.75} />} titulo="Incluido en kits" descripcion="No se puede inactivar mientras estos kits estén vigentes.">
              <ul className="-mx-4 divide-y divide-nh-border border-y border-nh-border text-[12px]">
                {producto.usadoEnKits.map((k) => (
                  <li key={k.id} className="px-4 py-1.5">
                    <Link href={rutaProducto(k.id)} className="font-mono font-semibold text-nh-strong hover:underline">
                      {k.sku}
                    </Link>
                    <p className="truncate text-[11px] text-nh-muted">{k.nombre}</p>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {!nuevo && (
            <Card titulo="Registro" className="text-[12px]">
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 tabular-nums">
                {producto.cpp !== undefined && (
                  <>
                    <dt className="text-nh-muted">Costo promedio</dt>
                    <dd className="text-right font-mono text-nh-strong">{formatoPesos(producto.cpp)}</dd>
                  </>
                )}
                {producto.costoUltimo !== undefined && (
                  <>
                    <dt className="text-nh-muted">Último costo</dt>
                    <dd className="text-right font-mono text-nh-strong">{formatoPesos(producto.costoUltimo)}</dd>
                  </>
                )}
                <dt className="text-nh-muted">Versión</dt>
                <dd className="text-right font-mono text-nh-strong">{producto.version}</dd>
                <dt className="text-nh-muted">Creado</dt>
                <dd className="text-right font-mono">{fecha.format(new Date(producto.creadoEn))}</dd>
                <dt className="text-nh-muted">Modificado</dt>
                <dd className="text-right font-mono">{fecha.format(new Date(producto.actualizadoEn))}</dd>
              </dl>
            </Card>
          )}
          {puedeGuardar && (
            <p className={cn('px-1 text-[11px] text-nh-muted')}>
              <Kbd>{etiquetaCombo('ctrl+s')}</Kbd> guarda desde cualquier campo. En «Códigos de barras», el lector agrega cada código con su Enter.
            </p>
          )}
        </aside>
      </form>

      {/* Fuera del formulario: cada vínculo se guarda al instante, sin Ctrl+S */}
      {!nuevo && <PanelRelaciones productoId={producto.id} editable={!bloqueadoComercial} />}
    </div>
  );
}