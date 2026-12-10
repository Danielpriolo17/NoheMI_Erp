/**
 * Codificación de códigos de barras para etiquetas (RF-05), sin dependencias:
 *  · EAN-13, UPC-A y EAN-8 para códigos GTIN con dígito de control válido;
 *  · Code 128 (subconjuntos B y C) para SKU, códigos internos y GTIN-14.
 * Devuelve módulos (true = barra) con zonas de silencio incluidas.
 */
import { codigoBarrasValido, tipoCodigoBarras } from '@nohemi/contracts';

export interface CodigoCodificado {
  readonly simbologia: 'EAN13' | 'EAN8' | 'CODE128';
  /** Un elemento por módulo; true = barra negra. */
  readonly modulos: readonly boolean[];
  /** Módulos de las guardas EAN (se dibujan más largas). */
  readonly guardas: ReadonlySet<number>;
  readonly texto: string;
}

// — EAN / UPC —

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const R = L.map((p) => [...p].map((b) => (b === '1' ? '0' : '1')).join(''));
const G = R.map((p) => [...p].reverse().join(''));
/** Paridad de los 6 dígitos izquierdos según el primer dígito del EAN-13. */
const PARIDAD = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
const SILENCIO_EAN = { izquierda: 11, derecha: 7 } as const;

function armarEan(partes: readonly { bits: string; guarda: boolean }[]): Pick<CodigoCodificado, 'modulos' | 'guardas'> {
  const modulos: boolean[] = Array(SILENCIO_EAN.izquierda).fill(false);
  const guardas = new Set<number>();
  for (const p of partes) {
    for (const b of p.bits) {
      if (p.guarda) guardas.add(modulos.length);
      modulos.push(b === '1');
    }
  }
  modulos.push(...Array<boolean>(SILENCIO_EAN.derecha).fill(false));
  return { modulos, guardas };
}

function ean13(codigo: string): CodigoCodificado {
  const d = [...codigo].map(Number);
  const paridad = PARIDAD[d[0] as number] as string;
  const izquierda = d.slice(1, 7).map((n, i) => ((paridad[i] === 'L' ? L : G)[n] as string)).join('');
  const derecha = d.slice(7).map((n) => R[n] as string).join('');
  return {
    simbologia: 'EAN13',
    ...armarEan([
      { bits: '101', guarda: true },
      { bits: izquierda, guarda: false },
      { bits: '01010', guarda: true },
      { bits: derecha, guarda: false },
      { bits: '101', guarda: true },
    ]),
    texto: codigo,
  };
}

function ean8(codigo: string): CodigoCodificado {
  const d = [...codigo].map(Number);
  return {
    simbologia: 'EAN8',
    ...armarEan([
      { bits: '101', guarda: true },
      { bits: d.slice(0, 4).map((n) => L[n] as string).join(''), guarda: false },
      { bits: '01010', guarda: true },
      { bits: d.slice(4).map((n) => R[n] as string).join(''), guarda: false },
      { bits: '101', guarda: true },
    ]),
    texto: codigo,
  };
}

// — Code 128 —

/** Anchos barra/espacio de los 106 símbolos (0–105) y el de parada. */
const C128 = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232',
] as const;
const PARADA = '2331112';
const INICIO_B = 104;
const INICIO_C = 105;
const CAMBIO_A_B = 100;
const CAMBIO_A_C = 99;
const SILENCIO_128 = 10;

/** Valores Code 128: subconjunto C (pares de dígitos) donde rinde, B para el resto. */
export function valoresCode128(texto: string): number[] {
  const soloDigitos = /^\d+$/.test(texto);
  const valores: number[] = [];
  if (soloDigitos && texto.length >= 2) {
    valores.push(INICIO_C);
    const pares = texto.length - (texto.length % 2);
    for (let i = 0; i < pares; i += 2) valores.push(Number(texto.slice(i, i + 2)));
    if (pares < texto.length) valores.push(CAMBIO_A_B, texto.charCodeAt(pares) - 32);
  } else {
    valores.push(INICIO_B);
    let i = 0;
    while (i < texto.length) {
      // Racha de 4+ dígitos pares en medio del texto: se compacta en C
      const racha = /^\d+/.exec(texto.slice(i))?.[0] ?? '';
      const util = racha.length - (racha.length % 2);
      if (util >= 4 && (i + util === texto.length || util >= 6)) {
        valores.push(CAMBIO_A_C);
        for (let j = 0; j < util; j += 2) valores.push(Number(racha.slice(j, j + 2)));
        i += util;
        if (i < texto.length) valores.push(CAMBIO_A_B);
        continue;
      }
      valores.push(texto.charCodeAt(i) - 32);
      i += 1;
    }
  }
  const control = valores.reduce((t, v, i) => t + v * (i === 0 ? 1 : i), 0) % 103;
  return [...valores, control];
}

function code128(texto: string): CodigoCodificado {
  const anchos = [...valoresCode128(texto).map((v) => C128[v] as string), PARADA].join('');
  const modulos: boolean[] = Array(SILENCIO_128).fill(false);
  [...anchos].forEach((w, i) => modulos.push(...Array<boolean>(Number(w)).fill(i % 2 === 0)));
  modulos.push(...Array<boolean>(SILENCIO_128).fill(false));
  return { simbologia: 'CODE128', modulos, guardas: new Set(), texto };
}

/** Caracteres que Code 128 B representa (ASCII imprimible). */
const CODIFICABLE = /^[\x20-\x7E]{1,48}$/;

/** Elige la simbología: EAN/UPC si es un GTIN válido de 8, 12 o 13 dígitos; si no, Code 128. */
export function codificar(codigo: string): CodigoCodificado | null {
  const c = codigo.trim();
  if (!CODIFICABLE.test(c)) return null;
  // Un SKU numérico con forma de GTIN pero sin dígito de control válido va en Code 128
  switch (codigoBarrasValido(c) ? tipoCodigoBarras(c) : 'INTERNO') {
    case 'EAN13':
      return ean13(c);
    case 'UPCA':
      // UPC-A es un EAN-13 que empieza por 0: mismas barras, se imprime sin el 0
      return { ...ean13(`0${c}`), texto: c };
    case 'EAN8':
      return ean8(c);
    default:
      return code128(c);
  }
}