/** Formatos de presentación en es-CO (cifras con tabular-nums en la UI). */
const entero = new Intl.NumberFormat('es-CO');
const pesos = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });

export const formatoEntero = (n: number): string => entero.format(n);

/** Monto decimal como texto ("1500000.00") → "$ 1.500.000". */
export const formatoPesos = (monto: string | number): string => pesos.format(Number(monto));

/** 'AAAA-MM-DD' → 'DD/MM/AAAA' sin pasar por Date (evita el corrimiento de zona horaria). */
export const fechaCorta = (iso: string): string => {
  const [a, m, d] = iso.split('-');
  return `${d}/${m}/${a}`;
};

/**
 * Monto escrito por el usuario → texto decimal para la API.
 * "1.500.000" → "1500000" · "1500000,50" → "1500000.50" · "1500000.5" → "1500000.5"
 */
export const normalizarMonto = (texto: string): string => {
  const t = texto.trim().replace(/[\s$]/g, '');
  if (/^\d+\.\d{1,2}$/.test(t)) return t;
  return t.replace(/\./g, '').replace(',', '.');
};