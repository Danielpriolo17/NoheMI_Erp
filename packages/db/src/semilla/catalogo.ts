import type { PrismaClient } from '../generated/prisma/client';

/** Unidades usuales en ferretería y materiales de construcción (RF-06). `decimales`: precisión al capturar. */
export const UNIDADES_BASE = [
  { codigo: 'UND', nombre: 'Unidad', decimales: 0 },
  { codigo: 'PAR', nombre: 'Par', decimales: 0 },
  { codigo: 'JGO', nombre: 'Juego', decimales: 0 },
  { codigo: 'DOC', nombre: 'Docena', decimales: 0 },
  { codigo: 'CIEN', nombre: 'Ciento', decimales: 0 },
  { codigo: 'MIL', nombre: 'Millar', decimales: 0 },
  { codigo: 'M', nombre: 'Metro', decimales: 2 },
  { codigo: 'CM', nombre: 'Centímetro', decimales: 0 },
  { codigo: 'M2', nombre: 'Metro cuadrado', decimales: 2 },
  { codigo: 'M3', nombre: 'Metro cúbico', decimales: 3 },
  { codigo: 'KG', nombre: 'Kilogramo', decimales: 3 },
  { codigo: 'G', nombre: 'Gramo', decimales: 0 },
  { codigo: 'LB', nombre: 'Libra', decimales: 2 },
  { codigo: 'TON', nombre: 'Tonelada', decimales: 3 },
  { codigo: 'L', nombre: 'Litro', decimales: 2 },
  { codigo: 'ML', nombre: 'Mililitro', decimales: 0 },
  { codigo: 'GAL', nombre: 'Galón', decimales: 2 },
  { codigo: 'CUNETE', nombre: 'Cuñete', decimales: 0 },
  { codigo: 'ROLLO', nombre: 'Rollo', decimales: 0 },
  { codigo: 'CAJA', nombre: 'Caja', decimales: 0 },
  { codigo: 'BULTO', nombre: 'Bulto', decimales: 0 },
  { codigo: 'PAQ', nombre: 'Paquete', decimales: 0 },
  { codigo: 'BOLSA', nombre: 'Bolsa', decimales: 0 },
  { codigo: 'TUBO', nombre: 'Tubo', decimales: 0 },
  { codigo: 'VARILLA', nombre: 'Varilla', decimales: 0 },
  { codigo: 'LAMINA', nombre: 'Lámina', decimales: 0 },
] as const;

/** Tarifas de IVA vigentes en Colombia para bienes. Exento y excluido se distinguen ante la DIAN. */
export const IMPUESTOS_IVA = [
  { codigo: 'IVA19', nombre: 'IVA 19 %', tarifa_pct: '19' },
  { codigo: 'IVA5', nombre: 'IVA 5 %', tarifa_pct: '5' },
  { codigo: 'IVA0', nombre: 'Exento de IVA (0 %)', tarifa_pct: '0' },
  { codigo: 'EXCLUIDO', nombre: 'Excluido de IVA', tarifa_pct: '0' },
] as const;

export interface ResumenCatalogo {
  readonly unidadesCreadas: number;
  readonly impuestosCreados: number;
}

/** Idempotente: crea solo lo que falta (no modifica unidades o impuestos ya existentes). */
export async function sembrarCatalogoBase(prisma: PrismaClient): Promise<ResumenCatalogo> {
  const unidades = await prisma.unidadMedida.createMany({ data: [...UNIDADES_BASE], skipDuplicates: true });
  const impuestos = await prisma.impuesto.createMany({
    data: IMPUESTOS_IVA.map((i) => ({ ...i, tipo: 'IVA' as const })),
    skipDuplicates: true,
  });
  return { unidadesCreadas: unidades.count, impuestosCreados: impuestos.count };
}