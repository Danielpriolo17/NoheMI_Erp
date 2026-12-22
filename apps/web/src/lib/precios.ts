import type { BadgeTono } from '@nohemi/ui';
import type { SegmentoCliente } from '@nohemi/contracts';
import { normalizarNumero } from '@/lib/compras';

export const TONO_SEGMENTO: Readonly<Record<SegmentoCliente, BadgeTono>> = {
  MOSTRADOR: 'neutro',
  MAYORISTA: 'primario',
  CONTRATISTA: 'alerta',
  INSTITUCIONAL: 'exito',
};

export const NOMBRES_ORIGEN_PRECIO = {
  MANUAL: 'Edición manual',
  AJUSTE_PORCENTAJE: 'Ajuste por porcentaje',
  COPIA_LISTA: 'Copia de otra lista',
  POR_MARGEN: 'Por margen sobre costo',
} as const;

const factorIva = (ivaPct: string) => 1 + Number(ivaPct) / 100;

/** Precio sin IVA (hasta 6 decimales) a partir de lo que el usuario escribe con IVA. */
export function sinIvaDesde(conIva: string, ivaPct: string): string {
  const n = Number(normalizarNumero(conIva));
  if (!Number.isFinite(n) || n <= 0) return '';
  return String(Math.round((n / factorIva(ivaPct)) * 1e6) / 1e6);
}

/** Precio con IVA a 2 decimales, para mostrar. */
export function conIvaDesde(sinIva: string, ivaPct: string): string {
  const n = Number(normalizarNumero(sinIva));
  if (!Number.isFinite(n) || n <= 0) return '';
  return (Math.round(n * factorIva(ivaPct) * 100) / 100).toFixed(2);
}