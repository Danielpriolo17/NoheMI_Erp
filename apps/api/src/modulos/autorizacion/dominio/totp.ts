import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * PIN dinámico del supervisor: TOTP según RFC 6238 (HMAC-SHA1, 6 dígitos, pasos de 30 s),
 * compatible con Google Authenticator, Microsoft Authenticator, Authy, etc.
 */
export const PASO_SEGUNDOS = 30;
export const DIGITOS = 6;
/** Tolerancia de ±1 paso (±30 s) por desfase de reloj del teléfono. */
export const VENTANA_PASOS = 1;

const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** Base32 (RFC 4648, sin relleno): formato estándar del secreto en las apps autenticadoras. */
export function base32Codificar(datos: Buffer): string {
  let bits = 0;
  let valor = 0;
  let salida = '';
  for (const byte of datos) {
    valor = (valor << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      salida += ALFABETO[(valor >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) salida += ALFABETO[(valor << (5 - bits)) & 31];
  return salida;
}

export function base32Decodificar(texto: string): Buffer {
  const limpio = texto.toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0;
  let valor = 0;
  const bytes: number[] = [];
  for (const c of limpio) {
    const i = ALFABETO.indexOf(c);
    if (i < 0) throw new Error('Secreto Base32 inválido');
    valor = (valor << 5) | i;
    bits += 5;
    if (bits >= 8) {
      bytes.push((valor >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** Paso de tiempo (contador) para un instante. */
export const pasoDe = (instante: Date): number => Math.floor(instante.getTime() / 1000 / PASO_SEGUNDOS);

/** HOTP (RFC 4226) para un contador: truncamiento dinámico del HMAC-SHA1. */
export function generarCodigo(secreto: Buffer, paso: number, digitos: number = DIGITOS): string {
  const contador = Buffer.alloc(8);
  contador.writeBigUInt64BE(BigInt(paso));
  const hmac = createHmac('sha1', secreto).update(contador).digest();
  const desplazamiento = (hmac[hmac.length - 1] as number) & 0x0f;
  const binario = hmac.readUInt32BE(desplazamiento) & 0x7fffffff;
  return String(binario % 10 ** digitos).padStart(digitos, '0');
}

/**
 * Verifica un código dentro de la ventana de tolerancia. Devuelve el paso que coincidió
 * (para impedir su reutilización) o null. La comparación es de tiempo constante.
 */
export function verificarCodigo(secreto: Buffer, codigo: string, ahora: Date, ventana: number = VENTANA_PASOS): number | null {
  if (!/^\d{6}$/.test(codigo)) return null;
  const recibido = Buffer.from(codigo);
  const actual = pasoDe(ahora);
  let coincide: number | null = null;
  for (let d = -ventana; d <= ventana; d++) {
    // Se recorren todos los pasos (sin salir antes) para no filtrar información por tiempo
    if (timingSafeEqual(Buffer.from(generarCodigo(secreto, actual + d)), recibido) && coincide === null) coincide = actual + d;
  }
  return coincide;
}

/** URI estándar para el QR de inscripción (Key Uri Format). */
export function uriInscripcion(secretoBase32: string, cuenta: string, emisor: string): string {
  const etiqueta = encodeURIComponent(`${emisor}:${cuenta}`);
  const params = new URLSearchParams({
    secret: secretoBase32,
    issuer: emisor,
    algorithm: 'SHA1',
    digits: String(DIGITOS),
    period: String(PASO_SEGUNDOS),
  });
  return `otpauth://totp/${etiqueta}?${params.toString()}`;
}

/** "JBSWY3DPEHPK3PXP" → "JBSW Y3DP EHPK 3PXP" (más fácil de dictar o teclear). */
export const agruparSecreto = (s: string): string => s.replace(/(.{4})(?=.)/g, '$1 ');