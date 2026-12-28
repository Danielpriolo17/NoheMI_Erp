import type { CotizacionDetalle, EstadoCotizacion } from '@nohemi/contracts';
import type { BadgeTono } from '@nohemi/ui';
import { formatoPesos } from './formato';

/** Estado visible de la cotización: etiqueta y tono. */
export const ESTADOS_COTIZACION: Readonly<Record<EstadoCotizacion, { etiqueta: string; tono: BadgeTono }>> = {
  BORRADOR: { etiqueta: 'Borrador', tono: 'neutro' },
  EMITIDA: { etiqueta: 'Emitida', tono: 'primario' },
  CONVERTIDA_PARCIAL: { etiqueta: 'Convertida en parte', tono: 'alerta' },
  CONVERTIDA: { etiqueta: 'Convertida', tono: 'exito' },
  VENCIDA: { etiqueta: 'Vencida', tono: 'peligro' },
  ANULADA: { etiqueta: 'Anulada', tono: 'neutro' },
};

/** 2027-01-06 → 6 ene 2027 */
export function fechaCotizacion(fecha: string): string {
  const [a, m, d] = fecha.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(a ?? 1970, (m ?? 1) - 1, d ?? 1)).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** Mensaje de texto con el resumen de la cotización, para WhatsApp o correo. */
export function resumenParaEnviar(c: CotizacionDetalle): string {
  const lineas = c.lineas.map((l) => `• ${l.nombre}: ${Number(l.cantidad).toLocaleString('es-CO')} ${l.unidad} × ${formatoPesos(l.precioUnitarioConIva)} = ${formatoPesos(l.total)}`);
  return [
    `Cotización ${c.numero} · ${c.sucursal.nombre}`,
    `Cliente: ${c.cliente.razonSocial}${c.obra ? ` · Obra ${c.obra.nombreObra}` : ''}`,
    '',
    ...lineas,
    '',
    `Subtotal: ${formatoPesos(c.subtotal)}`,
    `IVA: ${formatoPesos(c.impuestos)}`,
    ...(Number(c.valorFlete) > 0 ? [`Flete: ${formatoPesos(c.valorFlete)}`] : []),
    `Total: ${formatoPesos(c.total)}`,
    `Válida hasta el ${fechaCotizacion(c.vigenteHasta)}.`,
    ...(c.condiciones ? ['', c.condiciones] : []),
    '',
    `Atentamente, ${c.vendedor.nombre}`,
  ].join('\n');
}

/** wa.me exige el número en formato internacional: 300 123 4567 → 573001234567 (Colombia). */
export function enlaceWhatsapp(telefono: string | null, texto: string): string {
  const digitos = (telefono ?? '').replace(/\D/g, '');
  const numero = digitos.length === 10 && digitos.startsWith('3') ? `57${digitos}` : digitos;
  return `https://wa.me/${numero}?text=${encodeURIComponent(texto)}`;
}

export const enlaceCorreo = (email: string | null, asunto: string, cuerpo: string): string =>
  `mailto:${email ?? ''}?subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(cuerpo)}`;