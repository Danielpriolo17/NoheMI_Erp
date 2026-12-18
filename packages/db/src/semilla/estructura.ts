import type { PrismaClient } from '../generated/prisma/client';

export interface ResumenEstructura {
  readonly sucursalCreada: boolean;
  readonly bodegasCreadas: number;
}

/**
 * Estructura mínima para operar (RF-02 completo llega con su propia pantalla):
 *  · si no hay ninguna sucursal activa, crea "PRINCIPAL" (si ese código no existe ya);
 *  · toda sucursal activa sin bodegas recibe una de mostrador (factura y despacha)
 *    y una de almacén (recibe y despacha).
 * Idempotente: no modifica nada que ya exista.
 */
export async function sembrarEstructuraBase(prisma: PrismaClient): Promise<ResumenEstructura> {
  return prisma.$transaction(async (tx) => {
    let sucursalCreada = false;
    const activas = await tx.sucursal.count({ where: { estado: 'ACTIVO' } });
    if (activas === 0 && (await tx.sucursal.count({ where: { codigo: 'PRINCIPAL' } })) === 0) {
      await tx.sucursal.create({ data: { codigo: 'PRINCIPAL', nombre: 'Sede principal' } });
      sucursalCreada = true;
    }
    const sinBodegas = await tx.sucursal.findMany({ where: { estado: 'ACTIVO', bodegas: { none: {} } }, select: { id: true, codigo: true } });
    for (const s of sinBodegas) {
      const base = s.codigo.slice(0, 16);
      await tx.bodega.createMany({
        data: [
          { sucursal_id: s.id, codigo: `${base}-MOS`, nombre: 'Mostrador', tipo: 'MOSTRADOR', permite_facturacion: true, permite_despacho: true },
          { sucursal_id: s.id, codigo: `${base}-ALM`, nombre: 'Almacén', tipo: 'ALMACEN', permite_recepcion: true, permite_despacho: true },
        ],
      });
    }
    return { sucursalCreada, bodegasCreadas: sinBodegas.length * 2 };
  });
}