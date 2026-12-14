'use client';

import { type FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertOctagon, AlertTriangle, CheckCircle2, PackageOpen, Scissors, Send, X } from 'lucide-react';
import { ExistenciasProducto, ListaBodegas, NuevaMerma, type OrigenMerma, ProductoDetalle, ResultadoMerma } from '@nohemi/contracts';
import { Alerta, AreaTexto, Boton, Campo, Card, IconButton, Kbd, Selector, cn } from '@nohemi/ui';
import { SelectorProducto } from '@/components/catalogo/SelectorProducto';
import { Migas } from '@/components/comun/Migas';
import { useAtajos } from '@/hooks/UseAtajos';
import { useRecurso } from '@/hooks/useRecurso';
import { api, ErrorApi } from '@/lib/api';
import { notificarCambioAlertas } from '@/lib/alertas/eventos';
import { etiquetaCombo } from '@/lib/atajos';
import { formatoCantidad, normalizarDecimal } from '@/lib/catalogo';
import { erroresDeApi, erroresPorCampo } from '@/lib/formularios';
import { formatoCantidadInv } from '@/lib/inventario';

interface ProductoMerma {
  id: string;
  sku: string;
  nombre: string;
  unidadBase: string;
  decimales: number;
  categoria: string;
  /** Empaques que se pueden abrir: factor entero mayor que 1. */
  empaques: { id: string; codigo: string; factor: string }[];
}

type Resultado = { tono: 'exito'; datos: ResultadoMerma; producto: ProductoMerma; cantidad: string } | { tono: 'excedida'; mensaje: string };

const ORIGENES: Readonly<Record<OrigenMerma, { titulo: string; ayuda: string; icono: typeof Scissors }>> = {
  CORTE: { titulo: 'Merma de corte', ayuda: 'Retazo o sobrante que no se puede vender al fraccionar (cable, manguera, varilla, tela).', icono: Scissors },
  APERTURA_EMPAQUE: { titulo: 'Apertura de empaque', ayuda: 'Se abre una caja o bulto para vender por unidad; registre lo que llegó faltante o dañado (0 si estaba completo).', icono: PackageOpen },
};

/** CB-05 · Merma técnica: se aplica al Kardex de inmediato mientras no supere el tope mensual de la categoría. */
export function FormMerma() {
  const bodegas = useRecurso('/inventario/bodegas', ListaBodegas);
  const [bodegaId, setBodegaId] = useState('');
  const [origen, setOrigen] = useState<OrigenMerma>('CORTE');
  const [producto, setProducto] = useState<ProductoMerma | null>(null);
  const [disponible, setDisponible] = useState<string | null>(null);
  const [presentacionId, setPresentacionId] = useState('');
  const [empaques, setEmpaques] = useState('1');
  const [cantidad, setCantidad] = useState('');
  const [observacion, setObservacion] = useState('');
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [enviando, setEnviando] = useState(false);

  const fisicas = (bodegas.datos ?? []).filter((b) => !b.esVirtual);
  useEffect(() => {
    if (!bodegaId && fisicas.length === 1) setBodegaId(fisicas[0]?.id ?? '');
  }, [bodegaId, fisicas]);

  useEffect(() => {
    setDisponible(null);
    if (!producto || !bodegaId) return;
    let vigente = true;
    void api(`/inventario/existencias/producto/${producto.id}`, { esquema: ExistenciasProducto })
      .then((r) => vigente && setDisponible(r.porBodega.find((b) => b.bodega.id === bodegaId)?.disponible ?? '0'))
      .catch(() => undefined);
    return () => {
      vigente = false;
    };
  }, [producto, bodegaId]);

  const elegir = async (id: string) => {
    setGeneral(null);
    setErrores({});
    try {
      const p = await api(`/catalogo/productos/${id}`, { esquema: ProductoDetalle });
      const empaquesAbribles = p.presentaciones
        .filter((x) => x.estado === 'ACTIVO' && !x.esBase && Number.isInteger(Number(x.factor)) && Number(x.factor) > 1)
        .map((x) => ({ id: x.id, codigo: x.unidad.codigo, factor: x.factor }))
        .sort((a, b) => Number(a.factor) - Number(b.factor));
      setProducto({ id: p.id, sku: p.sku, nombre: p.nombre, unidadBase: p.unidadBase.codigo, decimales: p.unidadBase.decimales, categoria: p.categoria.ruta, empaques: empaquesAbribles });
      setPresentacionId(empaquesAbribles[0]?.id ?? '');
    } catch (e) {
      setGeneral(e instanceof Error ? e.message : 'No fue posible cargar el producto');
    }
  };

  const empaque = producto?.empaques.find((x) => x.id === presentacionId);
  const contenido = empaque ? Number(empaque.factor) * Number(empaques || 0) : 0;

  const limpiar = () => {
    setProducto(null);
    setCantidad('');
    setObservacion('');
    setEmpaques('1');
    setErrores({});
  };

  const enviar = async (e?: FormEvent) => {
    e?.preventDefault();
    if (enviando || !producto) return;
    setGeneral(null);
    setResultado(null);
    const apertura = origen === 'APERTURA_EMPAQUE';
    const datos = NuevaMerma.safeParse({
      bodegaId,
      productoId: producto.id,
      origen,
      cantidad: normalizarDecimal(cantidad) || (apertura ? '0' : ''),
      ...(apertura ? { presentacionAbiertaId: presentacionId || undefined, empaquesAbiertos: empaques || undefined } : {}),
      ...(observacion.trim() ? { observacion: observacion.trim() } : {}),
    });
    if (!datos.success) {
      setErrores(erroresPorCampo(datos.error.issues));
      setGeneral('Revise los campos marcados.');
      return;
    }
    setErrores({});
    setEnviando(true);
    try {
      const r = await api('/inventario/mermas', { metodo: 'POST', cuerpo: datos.data, esquema: ResultadoMerma });
      setResultado({ tono: 'exito', datos: r, producto, cantidad: datos.data.cantidad });
      limpiar();
    } catch (err) {
      if (err instanceof ErrorApi && err.codigo === 'MERMA_EXCEDIDA') {
        setResultado({ tono: 'excedida', mensaje: err.message });
        notificarCambioAlertas();
      } else {
        const r = erroresDeApi(err);
        setErrores(r.campos);
        setGeneral(r.general ?? 'Revise los campos marcados.');
      }
    }
    setEnviando(false);
  };

  useAtajos({ 'ctrl+s': () => void enviar() });

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Inventario y Compras', href: '/inventario' }, { titulo: 'Registrar merma' }]} />
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold text-nh-strong">Registrar merma técnica</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">Se descuenta del Kardex al instante dentro del tope mensual de la categoría. Si lo supera, no se registra y se alerta a auditoría (CB-05).</p>
        </div>
        <Boton type="submit" form="form-merma" icono={<Send size={15} />} cargando={enviando} disabled={!producto}>
          Registrar
          <Kbd className="ml-1 hidden border-white/30 bg-white/10 text-white sm:inline-flex">{etiquetaCombo('ctrl+s')}</Kbd>
        </Boton>
      </header>

      {resultado?.tono === 'exito' && (
        <Alerta tono="exito" icono={<CheckCircle2 size={15} />}>
          {resultado.datos.ajuste ? (
            <>
              {resultado.producto.sku}: {formatoCantidadInv(resultado.cantidad)} {resultado.producto.unidadBase} descontados con el documento{' '}
              <Link href={`/inventario/ajustes/${resultado.datos.ajuste.id}`} className="font-mono font-semibold underline">
                {resultado.datos.ajuste.numero}
              </Link>
              . Merma del mes: <span className="font-mono">{formatoCantidad(resultado.datos.porcentajeMes ?? '0')} %</span> de un tope de{' '}
              <span className="font-mono">{formatoCantidad(resultado.datos.topePct)} %</span>.
            </>
          ) : (
            <>Apertura de {resultado.producto.sku} registrada sin merma (queda la constancia en auditoría).</>
          )}
        </Alerta>
      )}
      {resultado?.tono === 'excedida' && (
        <Alerta tono="peligro" icono={<AlertOctagon size={15} />}>
          {resultado.mensaje}
        </Alerta>
      )}
      {general && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{general}</Alerta>}

      <form id="form-merma" onSubmit={(e) => void enviar(e)} noValidate className="space-y-5">
        <Card titulo="Tipo de merma">
          <div role="radiogroup" aria-label="Tipo de merma" className="grid gap-3 sm:grid-cols-2">
            {(Object.keys(ORIGENES) as OrigenMerma[]).map((o) => {
              const { titulo, ayuda, icono: Icono } = ORIGENES[o];
              const activo = origen === o;
              return (
                <button
                  key={o}
                  type="button"
                  role="radio"
                  aria-checked={activo}
                  onClick={() => {
                    setOrigen(o);
                    setErrores({});
                  }}
                  className={cn(
                    'flex gap-3 rounded-md border p-3 text-left transition-colors',
                    activo ? 'border-nh-primary-bright bg-nh-primary/10' : 'border-nh-border hover:border-nh-muted/60',
                  )}
                >
                  <Icono size={18} className={cn('mt-0.5 shrink-0', activo ? 'text-nh-primary-bright' : 'text-nh-muted')} aria-hidden />
                  <span>
                    <span className="block text-[13px] font-medium text-nh-strong">{titulo}</span>
                    <span className="block text-[12px] text-nh-muted">{ayuda}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </Card>

        <Card titulo="Producto y cantidad">
          <div className="space-y-4">
            <Selector
              etiqueta="Bodega"
              vacia="Seleccione…"
              opciones={fisicas.map((b) => ({ valor: b.id, etiqueta: `${b.sucursal} · ${b.nombre} (${b.codigo})` }))}
              value={bodegaId}
              error={errores.bodegaId}
              onChange={(e) => setBodegaId(e.target.value)}
            />
            {producto ? (
              <div className="flex items-start gap-3 rounded-md border border-nh-border bg-nh-canvas/50 px-3 py-2">
                <div className="min-w-0 flex-1 text-[12px]">
                  <p className="font-mono font-semibold text-nh-strong">{producto.sku}</p>
                  <p className="truncate text-nh-text">{producto.nombre}</p>
                  <p className="text-nh-muted">
                    {producto.categoria}
                    {disponible !== null && (
                      <>
                        {' '}
                        · Disponible <span className="font-mono text-nh-strong">{formatoCantidadInv(disponible)} {producto.unidadBase}</span>
                      </>
                    )}
                  </p>
                </div>
                <IconButton etiqueta="Cambiar producto" onClick={limpiar} className="text-nh-muted hover:bg-white/5 hover:text-nh-strong">
                  <X size={15} />
                </IconButton>
              </div>
            ) : (
              <SelectorProducto
                etiqueta="Producto"
                placeholder="Escanee o busque por SKU o nombre…"
                bloqueo={(p) => (p.esKit ? 'Es un kit' : p.controlaSerie ? 'Controla serie' : p.estado !== 'ACTIVO' ? 'No activo' : null)}
                onElegir={(p) => void elegir(p.id)}
              />
            )}
            {errores.productoId && <p className="text-[12px] text-nh-danger">{errores.productoId}</p>}

            {producto && origen === 'APERTURA_EMPAQUE' && (
              <div className="grid gap-4 sm:grid-cols-2">
                {producto.empaques.length === 0 ? (
                  <Alerta tono="alerta" icono={<AlertTriangle size={15} />} className="sm:col-span-2">
                    Este producto no tiene empaques que se abran por unidades (factor entero mayor que 1).
                  </Alerta>
                ) : (
                  <>
                    <Selector
                      etiqueta="Empaque abierto"
                      opciones={producto.empaques.map((x) => ({ valor: x.id, etiqueta: `${x.codigo} × ${formatoCantidad(x.factor)} ${producto.unidadBase}` }))}
                      value={presentacionId}
                      error={errores.presentacionAbiertaId}
                      onChange={(e) => setPresentacionId(e.target.value)}
                    />
                    <Campo
                      etiqueta="Empaques abiertos"
                      inputMode="numeric"
                      value={empaques}
                      error={errores.empaquesAbiertos}
                      ayuda={empaque && contenido > 0 ? `Contenido: ${formatoCantidad(contenido)} ${producto.unidadBase}` : undefined}
                      onChange={(e) => setEmpaques(e.target.value.replace(/\D/g, ''))}
                      className="[&_input]:font-mono"
                    />
                  </>
                )}
              </div>
            )}

            {producto && (
              <Campo
                etiqueta={`Merma (${producto.unidadBase})`}
                inputMode="decimal"
                placeholder={origen === 'APERTURA_EMPAQUE' ? '0 si el empaque estaba completo' : undefined}
                value={cantidad}
                error={errores.cantidad}
                ayuda={producto.decimales === 0 ? 'Solo unidades enteras.' : `Hasta ${producto.decimales} decimales.`}
                onChange={(e) => setCantidad(e.target.value)}
                className="[&_input]:font-mono"
              />
            )}
            <AreaTexto
              etiqueta="Observación (opcional)"
              rows={2}
              maxLength={300}
              placeholder="Ej.: retazo final del rollo, caja con 3 unidades rotas…"
              value={observacion}
              error={errores.observacion}
              onChange={(e) => setObservacion(e.target.value)}
            />
          </div>
        </Card>
      </form>
    </div>
  );
}