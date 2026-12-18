'use client';

import { type FormEvent, useState } from 'react';
import { AlertTriangle, FolderTree } from 'lucide-react';
import { type Categoria, EdicionCategoria, NIVELES_CATEGORIA, NuevaCategoria } from '@nohemi/contracts';
import { Alerta, Boton, Campo, Dialogo, Selector } from '@nohemi/ui';
import { api } from '@/lib/api';
import { decimalParaEditar, normalizarDecimal } from '@/lib/catalogo';
import { erroresDeApi, erroresPorCampo } from '@/lib/formularios';

interface Props {
  /** null = nueva categoría. */
  categoria: Categoria | null;
  /** Padre sugerido al crear una subcategoría desde el árbol. */
  padreInicial?: string | null;
  categorias: readonly Categoria[];
  onGuardada: () => void;
  onCancelar: () => void;
}

/** Ids de la categoría y de todo su subárbol: no pueden ser su propio padre. */
function subarbol(id: string, categorias: readonly Categoria[]): Set<string> {
  const r = new Set([id]);
  let crecio = true;
  while (crecio) {
    crecio = false;
    for (const c of categorias) {
      if (c.padreId && r.has(c.padreId) && !r.has(c.id)) {
        r.add(c.id);
        crecio = true;
      }
    }
  }
  return r;
}

/** Niveles que ocupa el subárbol bajo la categoría (1 = sin hijas). */
function profundidad(id: string, categorias: readonly Categoria[]): number {
  const hijas = categorias.filter((c) => c.padreId === id);
  return 1 + Math.max(0, ...hijas.map((h) => profundidad(h.id, categorias)));
}

/** RF-05 · Categoría con sus parámetros de control (CB-05 merma, margen mínimo, tolerancia de conteo). */
export function FormCategoria({ categoria, padreInicial = null, categorias, onGuardada, onCancelar }: Props) {
  const [v, setV] = useState({
    codigo: categoria?.codigo ?? '',
    nombre: categoria?.nombre ?? '',
    padreId: categoria?.padreId ?? padreInicial ?? '',
    topeMermaPct: decimalParaEditar(categoria?.topeMermaPct ?? '0'),
    margenMinimoPct: decimalParaEditar(categoria?.margenMinimoPct ?? '0'),
    toleranciaConteoPct: decimalParaEditar(categoria?.toleranciaConteoPct ?? '0'),
    estado: categoria?.estado ?? 'ACTIVO',
  });
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const excluidas = categoria ? subarbol(categoria.id, categorias) : new Set<string>();
  const niveles = categoria ? profundidad(categoria.id, categorias) : 1;
  const padres = categorias.filter((c) => c.estado === 'ACTIVO' && !excluidas.has(c.id) && c.nivel + niveles <= NIVELES_CATEGORIA);

  const fijar = <K extends keyof typeof v>(k: K, valor: (typeof v)[K]) => {
    setV((x) => ({ ...x, [k]: valor }));
    setErrores((x) => Object.fromEntries(Object.entries(x).filter(([c]) => c !== k)));
  };
  const texto = (k: 'codigo' | 'nombre' | 'topeMermaPct' | 'margenMinimoPct' | 'toleranciaConteoPct') => ({
    value: v[k],
    error: errores[k],
    onChange: (e: { target: { value: string } }) => fijar(k, e.target.value),
  });

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setGeneral(null);
    const cuerpo = {
      nombre: v.nombre,
      padreId: v.padreId || null,
      topeMermaPct: normalizarDecimal(v.topeMermaPct) || '0',
      margenMinimoPct: normalizarDecimal(v.margenMinimoPct) || '0',
      toleranciaConteoPct: normalizarDecimal(v.toleranciaConteoPct) || '0',
    };
    const datos = categoria ? EdicionCategoria.safeParse({ ...cuerpo, estado: v.estado }) : NuevaCategoria.safeParse({ ...cuerpo, codigo: v.codigo });
    if (!datos.success) return setErrores(erroresPorCampo(datos.error.issues));
    setEnviando(true);
    try {
      await api(categoria ? `/catalogo/categorias/${categoria.id}` : '/catalogo/categorias', { metodo: categoria ? 'PUT' : 'POST', cuerpo: datos.data });
      onGuardada();
    } catch (err) {
      const r = erroresDeApi(err);
      setErrores(r.campos);
      setGeneral(r.general);
      setEnviando(false);
    }
  };

  return (
    <Dialogo
      titulo={categoria ? `Editar categoría ${categoria.codigo}` : 'Nueva categoría'}
      descripcion={`Hasta ${NIVELES_CATEGORIA} niveles: categoría › subcategoría › línea. Las subcategorías sin valor propio heredan el comportamiento del producto.`}
      icono={<FolderTree size={18} strokeWidth={1.75} />}
      onCerrar={onCancelar}
      bloqueado={enviando}
      className="sm:max-w-xl"
      pie={
        <>
          <Boton variante="secundario" onClick={onCancelar} disabled={enviando}>
            Cancelar
          </Boton>
          <Boton type="submit" form="form-categoria" cargando={enviando}>
            {categoria ? 'Guardar cambios' : 'Crear categoría'}
          </Boton>
        </>
      }
    >
      <form id="form-categoria" onSubmit={(e) => void enviar(e)} noValidate className="space-y-5">
        {general && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{general}</Alerta>}
        <div className="grid gap-4 sm:grid-cols-2">
          {categoria ? (
            <Campo etiqueta="Código" value={categoria.codigo} disabled className="[&_input]:font-mono" />
          ) : (
            <Campo etiqueta="Código" placeholder="ELEC-CAB" maxLength={20} className="[&_input]:font-mono [&_input]:uppercase" data-autofocus {...texto('codigo')} />
          )}
          <Campo etiqueta="Nombre" placeholder="Cables" maxLength={120} {...texto('nombre')} {...(categoria ? { 'data-autofocus': true } : {})} />
          <Selector
            etiqueta="Categoría padre"
            className="sm:col-span-2"
            vacia="Ninguna (categoría principal)"
            opciones={padres.map((c) => ({ valor: c.id, etiqueta: c.ruta }))}
            value={v.padreId}
            error={errores.padreId}
            onChange={(e) => fijar('padreId', e.target.value)}
          />
        </div>
        <fieldset className="grid gap-4 sm:grid-cols-3">
          <legend className="mb-3 text-[11px] font-medium uppercase tracking-wider text-nh-muted">Parámetros de control (%)</legend>
          <Campo etiqueta="Tope de merma" inputMode="decimal" placeholder="0" ayuda="Corte de cable, varilla, manguera (CB-05)." className="[&_input]:text-right [&_input]:font-mono" {...texto('topeMermaPct')} />
          <Campo etiqueta="Margen mínimo" inputMode="decimal" placeholder="0" ayuda="Alerta al costear o al vender por debajo." className="[&_input]:text-right [&_input]:font-mono" {...texto('margenMinimoPct')} />
          <Campo etiqueta="Tolerancia de conteo" inputMode="decimal" placeholder="0" ayuda="Diferencia que obliga a reconteo." className="[&_input]:text-right [&_input]:font-mono" {...texto('toleranciaConteoPct')} />
        </fieldset>
        {categoria && (
          <Selector
            etiqueta="Estado"
            opciones={[
              { valor: 'ACTIVO', etiqueta: 'Activa' },
              { valor: 'INACTIVO', etiqueta: 'Inactiva (no admite productos nuevos)' },
            ]}
            value={v.estado}
            error={errores.estado}
            onChange={(e) => fijar('estado', e.target.value as 'ACTIVO' | 'INACTIVO')}
          />
        )}
      </form>
    </Dialogo>
  );
}