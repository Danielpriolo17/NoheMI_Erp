import type { MedioPago } from '@nohemi/contracts';

/** Orden y atajo de los medios en el diálogo de pago (Alt + número: F1 y F2 son la ayuda y la búsqueda). */
export const MEDIOS_POS: readonly { medio: MedioPago; etiqueta: string; atajo: string | null }[] = [
  { medio: 'EFECTIVO', etiqueta: 'Efectivo', atajo: 'alt+1' },
  { medio: 'TARJETA_DEBITO', etiqueta: 'Débito', atajo: 'alt+2' },
  { medio: 'TARJETA_CREDITO', etiqueta: 'Tarjeta crédito', atajo: 'alt+3' },
  { medio: 'TRANSFERENCIA', etiqueta: 'Transferencia', atajo: 'alt+4' },
  { medio: 'CHEQUE', etiqueta: 'Cheque', atajo: null },
  { medio: 'CREDITO_INTERNO', etiqueta: 'Crédito cliente', atajo: null },
  { medio: 'SALDO_FAVOR', etiqueta: 'Saldo a favor', atajo: null },
];

export const ETIQUETA_MEDIO: Readonly<Record<MedioPago, string>> = Object.fromEntries(MEDIOS_POS.map((m) => [m.medio, m.etiqueta])) as Record<MedioPago, string>;

/** Pesos con 2 decimales a partir de un número (evita errores de coma flotante). */
export const aPesos = (n: number): string => (Math.round(n * 100) / 100).toFixed(2);

/** Referencia del carrito para el registro de lo que se retira antes de cobrar (CB-07). */
export const nuevoCarrito = (): string => `car-${crypto.randomUUID().slice(0, 13)}`;

// — Báscula (Web Serial) —

interface PuertoSerie {
  open(o: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
}
interface SerieNavegador {
  requestPort(): Promise<PuertoSerie>;
  getPorts(): Promise<PuertoSerie[]>;
}
const serie = (): SerieNavegador | null => (typeof navigator !== 'undefined' && 'serial' in navigator ? (navigator as unknown as { serial: SerieNavegador }).serial : null);

/** El navegador puede leer una báscula conectada por USB/serie (Chrome y Edge de escritorio). */
export const basculaDisponible = (): boolean => serie() !== null;

/** Convierte lo que envía la báscula («ST,GS,+  12.345kg») a kilogramos. */
export function pesoDeTrama(trama: string): string | null {
  const m = trama.replace(',', '.').match(/(\d+(?:\.\d+)?)\s*(kg|g|lb)?/i);
  if (!m?.[1]) return null;
  const valor = Number(m[1]);
  const unidad = (m[2] ?? 'kg').toLowerCase();
  const kg = unidad === 'g' ? valor / 1000 : unidad === 'lb' ? valor * 0.45359237 : valor;
  return kg > 0 ? (Math.round(kg * 10_000) / 10_000).toString() : null;
}

/** Peso expresado en la unidad de la presentación (KG, G o LB). */
export function pesoEnUnidad(kg: string, unidad: string): string {
  const v = Number(kg);
  const r = unidad === 'G' ? v * 1000 : unidad === 'LB' ? v / 0.45359237 : v;
  return (Math.round(r * 10_000) / 10_000).toString();
}

/**
 * Lee una trama estable de la báscula (9600 baudios, la configuración de fábrica más común). La
 * primera vez el navegador pide elegir el puerto; luego lo recuerda.
 */
export async function leerBascula(esperaMs = 3000): Promise<string> {
  const s = serie();
  if (!s) throw new Error('Este navegador no puede leer la báscula: use Chrome o Edge, o digite el peso');
  const [recordado] = await s.getPorts();
  const puerto = recordado ?? (await s.requestPort());
  await puerto.open({ baudRate: 9600 });
  const lector = puerto.readable?.getReader();
  if (!lector) {
    await puerto.close();
    throw new Error('La báscula no envía datos');
  }
  const texto = new TextDecoder();
  let bufer = '';
  const limite = setTimeout(() => void lector.cancel(), esperaMs);
  try {
    for (;;) {
      const { value, done } = await lector.read();
      if (done) break;
      bufer += texto.decode(value, { stream: true });
      const lineas = bufer.split(/\r?\n/);
      for (const l of lineas.slice(0, -1)) {
        const peso = pesoDeTrama(l);
        if (peso) return peso;
      }
      bufer = lineas.at(-1) ?? '';
    }
    throw new Error('La báscula no respondió: verifique que esté encendida y estable');
  } finally {
    clearTimeout(limite);
    lector.releaseLock();
    await puerto.close().catch(() => undefined);
  }
}