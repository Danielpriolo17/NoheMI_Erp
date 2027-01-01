/**
 * RF-15 / CB-02 / CB-07 · Reglas de entrega: cierre del alistamiento con faltantes, código de salida
 * de un solo uso, cuándo portería puede liberar, vales de retiro que nunca exceden lo pendiente y
 * antigüedad del material en custodia; peso y volumen de una entrega (RF-16). Funciones puras.
 */
import { createHash, createHmac } from 'node:crypto';
import type { EstadoOrdenSalida } from '@nohemi/contracts';
import { CERO, Decimal, type DomainError, type Result, cantidad, dec, domainError, err, ok } from '@nohemi/domain-core';

export interface LineaPorAlistar {
  readonly id: string;
  readonly sku: string;
  readonly productoId: string;
  readonly cantidadBase: string;
}

export interface CierreAlistamiento {
  readonly estado: 'ALISTADA' | 'CON_FALTANTE';
  readonly lineas: readonly { readonly id: string; readonly alistada: string; readonly faltante: string }[];
  readonly faltantes: readonly { readonly sku: string; readonly productoId: string; readonly faltante: string }[];
  readonly hayQueEntregar: boolean;
}

/**
 * Cada línea se informa una vez y no se alista más de lo pedido. Lo que no se encontró es faltante
 * (CB-02): la orden cierra CON_FALTANTE y esa cantidad sigue en custodia del cliente.
 */
export function cerrarAlistamiento(lineas: readonly LineaPorAlistar[], informe: readonly { lineaId: string; alistada: string }[]): Result<CierreAlistamiento, DomainError> {
  const porId = new Map(informe.map((x) => [x.lineaId, x.alistada]));
  if (porId.size !== informe.length || porId.size !== lineas.length || lineas.some((l) => !porId.has(l.id))) {
    return err(domainError('VALIDACION', 'Informe la cantidad alistada de cada línea de la orden', { campo: 'lineas' }));
  }
  const cierre: { id: string; alistada: string; faltante: string }[] = [];
  const faltantes: { sku: string; productoId: string; faltante: string }[] = [];
  let total = CERO;
  for (const l of lineas) {
    const pedida = dec(l.cantidadBase);
    const alistada = cantidad(dec(porId.get(l.id) as string));
    if (alistada.gt(pedida)) return err(domainError('VALIDACION', `${l.sku}: se alista más de lo pedido (${pedida.toString()})`, { campo: 'lineas', sku: l.sku }));
    const faltante = pedida.minus(alistada);
    cierre.push({ id: l.id, alistada: alistada.toString(), faltante: faltante.toString() });
    if (faltante.gt(0)) faltantes.push({ sku: l.sku, productoId: l.productoId, faltante: faltante.toString() });
    total = total.plus(alistada);
  }
  return ok({ estado: faltantes.length ? 'CON_FALTANTE' : 'ALISTADA', lineas: cierre, faltantes, hayQueEntregar: total.gt(0) });
}

export const numeroDocumento = (prefijo: 'VR' | 'OS' | 'RT', n: bigint | number): string => `${prefijo}-${String(n).padStart(6, '0')}`;

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32(buf: Buffer): string {
  let bits = 0;
  let valor = 0;
  let salida = '';
  for (const byte of buf) {
    valor = (valor << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      salida += BASE32[(valor >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  return bits > 0 ? salida + BASE32[(valor << (5 - bits)) & 31] : salida;
}

/**
 * Código del QR de salida (CB-07): número legible + 80 bits de HMAC sobre el id de la orden. No se
 * puede fabricar sin la clave del servidor y se puede reimprimir; en la base solo queda su hash.
 */
export function codigoSalida(clave: Buffer, salidaId: string, numero: string): string {
  const firma = createHmac('sha256', clave).update(`orden-salida:${salidaId}`).digest();
  return `${numero.replace('-', '')}-${base32(firma).slice(0, 16)}`;
}

export const hashCodigo = (codigo: string): string => createHash('sha256').update(codigo.trim().toUpperCase()).digest('hex');

/**
 * ¿Puede portería liberar esta salida ahora? null si sí; si no, el motivo para el vigilante. Un
 * domicilio solo sale en el vehículo de su ruta, cuando logística confirmó el cargue (RF-16).
 */
export function motivoPorteria(s: {
  tipo: string;
  estado: EstadoOrdenSalida;
  porteria: { en: string; por: string } | null;
  ruta?: { numero: string; estado: string } | null;
}): string | null {
  if (s.porteria) return `Esta orden ya salió por portería (${s.porteria.por}): no se puede usar dos veces`;
  if (s.estado === 'ANULADO') return 'La orden de salida está anulada';
  if (s.estado !== 'CARGADO') return 'La mercancía aún no está lista en la zona de entrega';
  if (s.tipo === 'DOMICILIO') {
    if (!s.ruta) return 'Es un domicilio sin ruta: logística debe asignarlo a una planilla';
    if (s.ruta.estado !== 'EN_CARGUE') return `La ruta ${s.ruta.numero} no tiene el cargue confirmado`;
  }
  return null;
}

export interface MedidaLinea {
  readonly cantidad: string;
  readonly pesoKgBase: string;
  readonly volumenM3Base: string;
}

/**
 * RF-16 · Peso (kg, 2 decimales) y volumen (m³, 3 decimales) de una entrega desde el maestro de
 * productos, redondeados hacia arriba para no subestimar la carga. `sinMedidas` avisa que algún
 * producto no tiene peso o volumen registrado.
 */
export function medidasEntrega(lineas: readonly MedidaLinea[]): { pesoKg: string; volumenM3: string; sinMedidas: boolean } {
  let peso = CERO;
  let volumen = CERO;
  let sinMedidas = false;
  for (const l of lineas) {
    const q = dec(l.cantidad);
    if (dec(l.pesoKgBase).lte(0) || dec(l.volumenM3Base).lte(0)) sinMedidas = true;
    peso = peso.plus(q.times(dec(l.pesoKgBase)));
    volumen = volumen.plus(q.times(dec(l.volumenM3Base)));
  }
  return {
    pesoKg: peso.toDecimalPlaces(2, Decimal.ROUND_UP).toFixed(2),
    volumenM3: volumen.toDecimalPlaces(3, Decimal.ROUND_UP).toFixed(3),
    sinMedidas,
  };
}

export interface PendienteVale {
  readonly sku: string;
  readonly bodegaId: string;
  readonly pendiente: string;
}

/**
 * RF-15: un vale retira de una sola bodega y nunca más de lo pendiente (facturado − entregado −
 * cancelado − en proceso). La base de datos lo vuelve a verificar con bloqueo.
 */
export function validarVale(pedido: readonly { facturaLineaId: string; cantidad: string }[], pendientes: ReadonlyMap<string, PendienteVale>): Result<{ bodegaId: string }, DomainError> {
  let bodega: string | null = null;
  for (const l of pedido) {
    const p = pendientes.get(l.facturaLineaId);
    if (!p) return err(domainError('VALIDACION', 'Una línea no pertenece a la factura o no tiene material en custodia', { campo: 'lineas' }));
    if (bodega && bodega !== p.bodegaId) return err(domainError('VALIDACION', 'Un vale retira de una sola bodega: emita un vale por bodega', { campo: 'lineas' }));
    bodega = p.bodegaId;
    if (dec(l.cantidad).gt(dec(p.pendiente))) {
      return err(domainError('CUSTODIA_EXCEDIDA', `${p.sku}: quedan ${dec(p.pendiente).toString()} por retirar y se piden ${dec(l.cantidad).toString()}`, { sku: p.sku }));
    }
  }
  return bodega ? ok({ bodegaId: bodega }) : err(domainError('VALIDACION', 'Indique qué se retira', { campo: 'lineas' }));
}

/** Días calendario entre dos fechas AAAA-MM-DD. */
export const diasEntre = (desde: string, hasta: string): number => Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);

/** Parámetro entero positivo; si no, el valor por defecto. */
export function parametroDias(valor: unknown, porDefecto: number): number {
  const n = typeof valor === 'number' ? valor : typeof valor === 'string' ? Number(valor) : Number.NaN;
  return Number.isInteger(n) && n > 0 ? n : porDefecto;
}