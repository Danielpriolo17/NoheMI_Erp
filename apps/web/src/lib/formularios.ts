import { ErrorApi } from '@/lib/api';

type Problema = { readonly path: readonly PropertyKey[]; readonly message: string };

/** Primer mensaje de cada campo (ruta completa con puntos: "perifericos.bascula.puerto"). */
export function erroresPorCampo(problemas: readonly Problema[]): Record<string, string> {
  const r: Record<string, string> = {};
  for (const p of problemas) r[p.path.map(String).join('.')] ??= p.message;
  return r;
}

/** Traduce un error de la API a errores por campo (400 de validación) o a un mensaje general. */
export function erroresDeApi(e: unknown): { campos: Record<string, string>; general: string | null } {
  if (e instanceof ErrorApi && e.campos?.length) {
    return { campos: erroresPorCampo(e.campos.map((c) => ({ path: c.ruta.split('.'), message: c.mensaje }))), general: null };
  }
  if (e instanceof ErrorApi && e.codigo === 'SIN_CONEXION') return { campos: {}, general: 'No hay conexión con el servidor. Verifique la red.' };
  return { campos: {}, general: e instanceof Error ? e.message : 'No fue posible completar la operación' };
}