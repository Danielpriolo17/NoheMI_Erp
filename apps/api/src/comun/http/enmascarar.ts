/**
 * Elimina recursivamente las claves indicadas de una respuesta (objetos, arreglos,
 * anidados). Se aplica ANTES de serializar: el dato sensible nunca sale del servidor.
 */
export function enmascarar(valor: unknown, campos: ReadonlySet<string>): unknown {
  if (campos.size === 0 || valor === null || typeof valor !== 'object') return valor;
  if (Array.isArray(valor)) return valor.map((v) => enmascarar(v, campos));
  if (valor instanceof Date) return valor;
  const salida: Record<string, unknown> = {};
  for (const [clave, v] of Object.entries(valor as Record<string, unknown>)) {
    if (!campos.has(clave)) salida[clave] = enmascarar(v, campos);
  }
  return salida;
}