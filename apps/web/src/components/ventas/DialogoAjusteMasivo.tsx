'use client';

import { useState } from 'react';
import { AlertTriangle, Wand2 } from 'lucide-react';
import { AjusteMasivo, type AjusteMasivoValidado, type Categoria, type ListaPrecioResumen, PreciosGuardados, REDONDEOS, VistaAjusteMasivo } from '@nohemi/contracts';
import { Alerta, Boton, Campo, Casilla, Dialogo, Selector, cn } from '@nohemi/ui';
import { api } from '@/lib/api';
import { formatoEntero, formatoPesos } from '@/lib/formato';
import { erroresDeApi, erroresPorCampo } from '@/lib/formularios';

type Modo = AjusteMasivoValidado['modo'];
const MODOS: readonly { modo: Modo; titulo: string; descripcion: string }[] = [
  { modo: 'PORCENTAJE', titulo: 'Subir o bajar un porcentaje', descripcion: 'Sobre los precios que ya tiene esta lista.' },
  { modo: 'COPIA_LISTA', titulo: 'Copiar de otra lista', descripcion: 'Con un porcentaje encima o debajo, p. ej. mayorista = mostrador − 8 %.' },
  { modo: 'POR_MARGEN', titulo: 'Calcular por margen sobre el costo', descripcion: 'Costo promedio × (1 + margen). Útil para productos nuevos.' },
];
const ETIQUETA_REDONDEO: Readonly<Record<(typeof REDONDEOS)[number], string>> = {
  '0': 'Sin redondear',
  '10': 'A $10',
  '50': 'A $50',
  '100': 'A $100',
  '500': 'A $500',
  '1000': 'A $1.000',
};

/**
 * Ajuste masivo con vista previa: primero muestra cuántos precios cambian, ejemplos con IVA y
 * cuántos quedarían bajo el margen mínimo (esos no se aplican); luego aplica en una transacción.
 */
export function DialogoAjusteMasivo({
  lista,
  listas,
  categorias,
  onAplicado,
  onCerrar,
}: {
  lista: ListaPrecioResumen;
  listas: readonly ListaPrecioResumen[];
  categorias: readonly Categoria[];
  onAplicado: (actualizados: number) => void;
  onCerrar: () => void;
}) {
  const [modo, setModo] = useState<Modo>('PORCENTAJE');
  const [porcentaje, setPorcentaje] = useState('');
  const [margen, setMargen] = useState('30');
  const [origenId, setOrigenId] = useState(listas.find((l) => l.predeterminada && l.id !== lista.id)?.id ?? '');
  const [categoriaId, setCategoriaId] = useState('');
  const [sobrescribir, setSobrescribir] = useState(false);
  const [redondeo, setRedondeo] = useState<(typeof REDONDEOS)[number]>('50');
  const [vista, setVista] = useState<VistaAjusteMasivo | null>(null);
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const cuerpo = () => {
    const comun = { categoriaId: categoriaId || null, redondeo };
    if (modo === 'PORCENTAJE') return { modo, porcentaje: porcentaje.replace(',', '.'), ...comun };
    if (modo === 'COPIA_LISTA') return { modo, origenId, porcentaje: porcentaje.replace(',', '.') || '0', sobrescribir, ...comun };
    return { modo, margenPct: margen.replace(',', '.'), sobrescribir, ...comun };
  };
  const cambio = <T,>(f: (v: T) => void) => (v: T) => {
    f(v);
    setVista(null);
  };
  const enviar = async (aplicar: boolean) => {
    const d = AjusteMasivo.safeParse(cuerpo());
    if (!d.success) {
      setErrores(erroresPorCampo(d.error.issues));
      return;
    }
    setErrores({});
    setGeneral(null);
    setEnviando(true);
    try {
      if (aplicar) {
        const r = await api(`/ventas/listas/${lista.id}/ajuste-masivo`, { metodo: 'POST', cuerpo: d.data, esquema: PreciosGuardados });
        onAplicado(r.actualizados);
      } else {
        setVista(await api(`/ventas/listas/${lista.id}/ajuste-masivo/vista-previa`, { metodo: 'POST', cuerpo: d.data, esquema: VistaAjusteMasivo }));
      }
    } catch (e) {
      const r = erroresDeApi(e);
      setErrores(r.campos);
      setGeneral(r.general);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Dialogo
      titulo={`Ajuste masivo · ${lista.nombre}`}
      icono={<Wand2 size={18} />}
      onCerrar={onCerrar}
      bloqueado={enviando}
      className="sm:max-w-2xl"
      pie={
        <>
          <Boton variante="secundario" onClick={onCerrar} disabled={enviando}>
            Cancelar
          </Boton>
          {vista ? (
            <Boton onClick={() => void enviar(true)} disabled={enviando || vista.afectados === 0}>
              Aplicar a {formatoEntero(vista.afectados)} precio{vista.afectados === 1 ? '' : 's'}
            </Boton>
          ) : (
            <Boton onClick={() => void enviar(false)} disabled={enviando}>
              Ver vista previa
            </Boton>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {general && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{general}</Alerta>}
        <fieldset className="space-y-2">
          <legend className="mb-1 text-[12px] font-medium text-nh-text">Qué hacer</legend>
          {MODOS.map((m) => (
            <label key={m.modo} className={cn('flex cursor-pointer items-start gap-2 rounded-md border p-2.5 text-[13px]', modo === m.modo ? 'border-nh-primary-bright bg-nh-primary/10' : 'border-nh-border')}>
              <input type="radio" name="modo" checked={modo === m.modo} onChange={() => cambio(setModo)(m.modo)} className="mt-0.5 accent-nh-primary-bright" />
              <span>
                <span className="block text-nh-strong">{m.titulo}</span>
                <span className="block text-[12px] text-nh-muted">{m.descripcion}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-2">
          {modo === 'COPIA_LISTA' && (
            <Selector
              etiqueta="Lista de origen"
              value={origenId}
              vacia="Seleccione…"
              error={errores.origenId}
              onChange={(e) => cambio(setOrigenId)(e.target.value)}
              opciones={listas.filter((l) => l.id !== lista.id && l.estado === 'ACTIVO').map((l) => ({ valor: l.id, etiqueta: l.nombre }))}
            />
          )}
          {modo !== 'POR_MARGEN' ? (
            <Campo
              etiqueta={modo === 'PORCENTAJE' ? 'Porcentaje (negativo para bajar)' : 'Porcentaje sobre el origen'}
              inputMode="decimal"
              value={porcentaje}
              placeholder={modo === 'PORCENTAJE' ? '5' : '-8'}
              error={errores.porcentaje}
              onChange={(e) => cambio(setPorcentaje)(e.target.value)}
            />
          ) : (
            <Campo etiqueta="Margen sobre el costo (%)" inputMode="decimal" value={margen} error={errores.margenPct} onChange={(e) => cambio(setMargen)(e.target.value)} />
          )}
          <Selector
            etiqueta="Solo la categoría (con sus subcategorías)"
            value={categoriaId}
            vacia="Todas"
            onChange={(e) => cambio(setCategoriaId)(e.target.value)}
            opciones={categorias.filter((c) => c.estado === 'ACTIVO').map((c) => ({ valor: c.id, etiqueta: c.ruta }))}
          />
          <Selector
            etiqueta="Redondear el precio con IVA"
            value={redondeo}
            onChange={(e) => cambio(setRedondeo)(e.target.value as (typeof REDONDEOS)[number])}
            opciones={REDONDEOS.map((r) => ({ valor: r, etiqueta: ETIQUETA_REDONDEO[r] }))}
          />
        </div>
        {modo !== 'PORCENTAJE' && (
          <Casilla
            etiqueta="Reemplazar también los precios que ya existen"
            descripcion="Sin marcar, solo llena las presentaciones que aún no tienen precio en esta lista."
            checked={sobrescribir}
            onChange={(e) => cambio(setSobrescribir)(e.target.checked)}
          />
        )}
        {vista && (
          <div className="space-y-2 rounded-md border border-nh-border bg-nh-canvas/60 p-3 text-[12px]">
            <p className="text-nh-strong">
              Cambian <strong className="font-mono">{formatoEntero(vista.afectados)}</strong> precios.
              {vista.omitidos > 0 && <span className="text-nh-muted"> {formatoEntero(vista.omitidos)} sin dato para calcular (sin precio, sin costo o ya con precio).</span>}
            </p>
            {vista.bajoMargen > 0 && (
              <p className="text-nh-warning">
                {formatoEntero(vista.bajoMargen)} quedarían por debajo del margen mínimo de su categoría: no se aplican.
              </p>
            )}
            {vista.ejemplos.length > 0 && (
              <table className="w-full tabular-nums">
                <thead className="text-[10px] uppercase tracking-wider text-nh-muted">
                  <tr>
                    <th className="py-1 text-left font-medium">Producto</th>
                    <th className="py-1 text-right font-medium">Antes con IVA</th>
                    <th className="py-1 text-right font-medium">Después con IVA</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-nh-border">
                  {vista.ejemplos.map((e) => (
                    <tr key={`${e.sku}-${e.unidad}`}>
                      <td className="py-1">
                        <span className="font-mono text-nh-strong">{e.sku}</span> <span className="text-nh-muted">{e.unidad}</span>
                      </td>
                      <td className="py-1 text-right font-mono text-nh-muted">{e.antesConIva ? formatoPesos(e.antesConIva) : '—'}</td>
                      <td className="py-1 text-right font-mono text-nh-strong">{formatoPesos(e.despuesConIva)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>
    </Dialogo>
  );
}