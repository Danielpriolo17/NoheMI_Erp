import { type DomainError, domainError } from './errors';
import { type Result, err, ok } from './result';

export type TipoIdentificacion = 'NIT' | 'CC' | 'CE' | 'PASAPORTE' | 'NIT_EXTRANJERO';

/** Pesos primos de la DIAN para el dígito de verificación, de derecha a izquierda. */
const PESOS = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71] as const;

/**
 * Dígito de verificación (DV) de un NIT colombiano, módulo 11 de la DIAN.
 * `digitoVerificacion('900373115')` → `'3'`
 */
export function digitoVerificacion(nit: string): string {
  const digitos = nit.replace(/\D/g, '');
  if (digitos.length === 0 || digitos.length > PESOS.length) throw new RangeError('NIT inválido para calcular el DV');
  let suma = 0;
  for (let i = 0; i < digitos.length; i++) {
    suma += Number(digitos[digitos.length - 1 - i]) * (PESOS[i] as number);
  }
  const residuo = suma % 11;
  return String(residuo > 1 ? 11 - residuo : residuo);
}

export interface IdentificacionNormalizada {
  readonly numero: string;
  readonly dv: string | null;
}

/**
 * Valida y normaliza una identificación tributaria. El NIT se guarda sin puntos ni DV; si el
 * usuario escribe el DV (con o sin guion) debe coincidir con el calculado.
 */
export function normalizarIdentificacion(
  tipo: TipoIdentificacion,
  numero: string,
  dvDigitado?: string | null,
): Result<IdentificacionNormalizada, DomainError> {
  const limpio = numero.trim().toUpperCase().replace(/[.\s]/g, '');
  if (tipo === 'NIT') {
    const m = /^(\d{6,15})(?:-(\d))?$/.exec(limpio);
    if (!m) return err(domainError('VALIDACION', 'El NIT debe tener entre 6 y 15 dígitos (sin el DV o separado con guion)', { campo: 'numeroIdentificacion' }));
    const base = m[1] as string;
    const dv = digitoVerificacion(base);
    const escrito = m[2] ?? (dvDigitado?.trim() || null);
    if (escrito !== null && escrito !== dv) {
      return err(domainError('VALIDACION', `El dígito de verificación no corresponde: para ${base} es ${dv}`, { campo: 'dv' }));
    }
    return ok({ numero: base, dv });
  }
  if (tipo === 'CC' || tipo === 'CE') {
    if (!/^\d{3,15}$/.test(limpio)) return err(domainError('VALIDACION', 'La identificación solo admite dígitos (3 a 15)', { campo: 'numeroIdentificacion' }));
    return ok({ numero: limpio, dv: null });
  }
  if (!/^[A-Z0-9-]{3,20}$/.test(limpio)) return err(domainError('VALIDACION', 'Identificación inválida: letras, dígitos y guion (3 a 20)', { campo: 'numeroIdentificacion' }));
  return ok({ numero: limpio, dv: null });
}

/** "900373115" + "3" → "900.373.115-3" */
export function formatoNit(numero: string, dv: string | null): string {
  const conPuntos = /^\d+$/.test(numero) ? numero.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : numero;
  return dv ? `${conPuntos}-${dv}` : conPuntos;
}