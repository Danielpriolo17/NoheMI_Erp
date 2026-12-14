'use client';

import { type KeyboardEvent, useState } from 'react';
import { AlertTriangle, ChevronDown, Gauge, Pencil, Save } from 'lucide-react';
import { ParametrosStockEntrada, ParametrosStockProducto } from '@nohemi/contracts';
import { Alerta, Badge, Boton, Campo, Card, Dialogo, IconButton } from '@nohemi/ui';
import { useRecurso } from '@/hooks/useRecurso';
import { api } from '@/lib/api';
import { decimalParaEditar, normalizarDecimal } from '@/lib/catalogo';
import { erroresDeApi, erroresPorCampo } from '@/lib/formularios';
import { NIVELES_STOCK, formatoCantidadInv, nivelSinConsumo } from '@/lib/inventario';
import { useSesion } from '@/lib/sesion/SesionProvider';

type FilaParametros = ParametrosStockProducto['bodegas'][number];

/** RF-09 · Stock mínimo, máximo y días de reposición del producto en cada bodega. */
export function ParametrosStockCard({ productoId }: { productoId: string }) {
  const { tienePermiso } = useSesion();
  const puedeEditar = tienePermiso('compras:editar');
  const p = useRecurso(`/inventario/parametros-stock/producto/${productoId}`, ParametrosStockProducto);
  const [editando, setEditando] = useState<FilaParametros | null>(null);
  const [todas, setTodas] = useState(false);
  const unidad = p.datos?.unidadBase.codigo ?? '';
  // Con muchas bodegas, primero las que tienen existencias o parámetros; el resto se despliega
  const filas = p.datos?.bodegas ?? [];
  const relevantes = filas.filter((b) => Number(b.fisico) > 0 || nivelSinConsumo(b) !== 'SIN_PARAMETROS');
  const plegar = filas.length > 4 && !todas;
  const visibles = plegar ? relevantes : filas;
  const ocultas = filas.length - visibles.length;

  return (
    <Card icono={<Gauge size={20} strokeWidth={1.75} />} titulo="Stock mínimo y máximo" descripcion="Al cruzarlos se generan alertas y sugerencias de compra. 0 = sin límite.">
      {p.error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{p.error}</Alerta>}
      {p.datos && p.datos.bodegas.length === 0 && <p className="text-[12px] text-nh-muted">No hay bodegas físicas activas.</p>}
      {visibles.length > 0 && (
        <ul className="-mx-4 divide-y divide-nh-border border-y border-nh-border text-[12px]">
          {visibles.map((b) => {
            const nivel = nivelSinConsumo(b);
            return (
              <li key={b.bodega.id} className="flex items-center gap-3 px-4 py-2">
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-nh-strong">{b.bodega.nombre}</span>
                    <span className="shrink-0 font-mono text-[10px] text-nh-muted">{b.bodega.codigo}</span>
                    {nivel !== 'NORMAL' && nivel !== 'SIN_PARAMETROS' && <Badge tono={NIVELES_STOCK[nivel].tono}>{NIVELES_STOCK[nivel].etiqueta}</Badge>}
                  </span>
                  <span className="block font-mono text-[11px] tabular-nums text-nh-muted">
                    {nivel === 'SIN_PARAMETROS'
                      ? 'Sin parámetros'
                      : `Mín ${formatoCantidadInv(b.stockMinimo)} · Máx ${Number(b.stockMaximo) > 0 ? formatoCantidadInv(b.stockMaximo) : '—'} · ${b.diasReposicion} d`}
                  </span>
                </span>
                <span className="text-right font-mono tabular-nums">
                  <span className="block font-semibold text-nh-strong">{formatoCantidadInv(b.disponible)}</span>
                  <span className="block text-[10px] text-nh-muted">{unidad} disp.</span>
                </span>
                {puedeEditar && (
                  <IconButton etiqueta={`Editar parámetros en ${b.bodega.nombre} (${b.bodega.codigo})`} onClick={() => setEditando(b)} className="text-nh-muted hover:bg-white/5 hover:text-nh-strong">
                    <Pencil size={14} />
                  </IconButton>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {plegar && ocultas > 0 && (
        <button
          type="button"
          onClick={() => setTodas(true)}
          className={`inline-flex items-center gap-1 text-[12px] text-nh-primary-bright hover:underline ${visibles.length > 0 ? 'mt-3' : ''}`}
        >
          <ChevronDown size={13} aria-hidden />
          {visibles.length > 0 ? `Otras ${ocultas} bodegas sin existencias ni parámetros` : `Configurar en una de las ${ocultas} bodegas`}
        </button>
      )}
      {editando && p.datos && (
        <DialogoParametros
          productoId={productoId}
          fila={editando}
          unidad={p.datos.unidadBase}
          onCerrar={() => setEditando(null)}
          onGuardado={() => {
            setEditando(null);
            void p.recargar();
          }}
        />
      )}
    </Card>
  );
}

function DialogoParametros({
  productoId,
  fila,
  unidad,
  onCerrar,
  onGuardado,
}: {
  productoId: string;
  fila: FilaParametros;
  unidad: { codigo: string; decimales: number };
  onCerrar: () => void;
  onGuardado: () => void;
}) {
  const [minimo, setMinimo] = useState(() => decimalParaEditar(fila.stockMinimo));
  const [maximo, setMaximo] = useState(() => decimalParaEditar(fila.stockMaximo));
  const [dias, setDias] = useState(() => String(fila.diasReposicion));
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const guardar = async () => {
    if (guardando) return;
    setGeneral(null);
    const datos = ParametrosStockEntrada.safeParse({ stockMinimo: normalizarDecimal(minimo) || '0', stockMaximo: normalizarDecimal(maximo) || '0', diasReposicion: dias || '0' });
    if (!datos.success) {
      setErrores(erroresPorCampo(datos.error.issues));
      return;
    }
    setErrores({});
    setGuardando(true);
    try {
      await api(`/inventario/parametros-stock/${productoId}/${fila.bodega.id}`, { metodo: 'PUT', cuerpo: datos.data });
      onGuardado();
      return;
    } catch (err) {
      const r = erroresDeApi(err);
      setErrores(r.campos);
      setGeneral(r.general);
    }
    setGuardando(false);
  };

  const alEnter = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    void guardar();
  };

  const decimales = unidad.decimales === 0 ? 'Solo enteros' : `Hasta ${unidad.decimales} decimales`;
  return (
    <Dialogo
      titulo="Parámetros de reposición"
      descripcion={`${fila.bodega.sucursal} · ${fila.bodega.nombre} (${fila.bodega.codigo})`}
      icono={<Gauge size={18} />}
      onCerrar={onCerrar}
      bloqueado={guardando}
      pie={
        <>
          <Boton variante="secundario" onClick={onCerrar} disabled={guardando}>
            Cancelar
          </Boton>
          <Boton icono={<Save size={15} />} cargando={guardando} onClick={() => void guardar()}>
            Guardar
          </Boton>
        </>
      }
    >
      {/* Sin <form>: la tarjeta vive dentro del formulario de la ficha y no se pueden anidar */}
      <div onKeyDown={alEnter} className="space-y-4">
        {general && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{general}</Alerta>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo
            etiqueta={`Stock mínimo (${unidad.codigo})`}
            inputMode="decimal"
            autoFocus
            value={minimo}
            onChange={(e) => setMinimo(e.target.value)}
            error={errores.stockMinimo}
            ayuda={`Alerta al llegar a este nivel. ${decimales}.`}
            className="[&_input]:font-mono"
          />
          <Campo
            etiqueta={`Stock máximo (${unidad.codigo})`}
            inputMode="decimal"
            value={maximo}
            onChange={(e) => setMaximo(e.target.value)}
            error={errores.stockMaximo}
            ayuda="Tope de la compra sugerida. 0 = sin máximo."
            className="[&_input]:font-mono"
          />
          <Campo
            etiqueta="Días de reposición"
            inputMode="numeric"
            value={dias}
            onChange={(e) => setDias(e.target.value.replace(/\D/g, ''))}
            error={errores.diasReposicion}
            ayuda="Lo que tarda el proveedor en entregar: adelanta la alerta según el consumo diario."
            className="[&_input]:font-mono"
          />
        </div>
        <p className="text-[12px] text-nh-muted">
          Hoy: <span className="font-mono text-nh-strong">{formatoCantidadInv(fila.disponible)} {unidad.codigo}</span> disponibles · {formatoCantidadInv(fila.fisico)} físicos.
        </p>
      </div>
    </Dialogo>
  );
}