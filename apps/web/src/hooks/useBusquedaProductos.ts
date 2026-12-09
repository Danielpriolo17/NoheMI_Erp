'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { type FiltroProductos, type ProductoResumen, ResultadoProductos } from '@nohemi/contracts';
import { api } from '@/lib/api';

export interface BusquedaProductos {
  readonly elementos: readonly ProductoResumen[];
  readonly hayMas: boolean;
  readonly cargando: boolean;
  readonly error: string | null;
  /** true después de la primera respuesta para el filtro vigente. */
  readonly listo: boolean;
  cargarMas(): void;
  recargar(): void;
}

const consulta = (f: FiltroProductos, desde: number) => {
  const p = new URLSearchParams();
  if (f.q?.trim()) p.set('q', f.q.trim());
  if (f.categoriaId) p.set('categoriaId', f.categoriaId);
  if (f.marcaId) p.set('marcaId', f.marcaId);
  if (f.estado) p.set('estado', f.estado);
  p.set('limite', String(f.limite ?? 50));
  if (desde > 0) p.set('desde', String(desde));
  return `/catalogo/productos?${p.toString()}`;
};

/**
 * Búsqueda de catálogo con espera de 200 ms entre teclas y cancelación de la consulta
 * anterior (RNF-01): solo la última respuesta llega a la pantalla. `activo` = false no consulta.
 */
export function useBusquedaProductos(filtro: FiltroProductos, activo = true, esperaMs = 200): BusquedaProductos {
  const [elementos, setElementos] = useState<readonly ProductoResumen[]>([]);
  const [hayMas, setHayMas] = useState(false);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listo, setListo] = useState(false);
  const [version, setVersion] = useState(0);
  const control = useRef<AbortController | null>(null);
  const clave = JSON.stringify(filtro);

  const pedir = useCallback(
    async (desde: number) => {
      control.current?.abort();
      const c = new AbortController();
      control.current = c;
      setCargando(true);
      try {
        const r = await api(consulta(JSON.parse(clave) as FiltroProductos, desde), { esquema: ResultadoProductos, signal: c.signal });
        setElementos((previos) => (desde === 0 ? r.elementos : [...previos, ...r.elementos]));
        setHayMas(r.hayMas);
        setError(null);
        setListo(true);
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return;
        setError(e instanceof Error ? e.message : 'No fue posible buscar');
      } finally {
        if (control.current === c) setCargando(false);
      }
    },
    [clave],
  );

  useEffect(() => {
    if (!activo) {
      control.current?.abort();
      setElementos([]);
      setHayMas(false);
      setListo(false);
      setCargando(false);
      return;
    }
    setListo(false);
    const t = setTimeout(() => void pedir(0), esperaMs);
    return () => clearTimeout(t);
  }, [activo, pedir, esperaMs, version]);

  useEffect(() => () => control.current?.abort(), []);

  return {
    elementos,
    hayMas,
    cargando,
    error,
    listo,
    cargarMas: () => void pedir(elementos.length),
    recargar: () => setVersion((v) => v + 1),
  };
}