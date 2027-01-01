import { randomUUID } from 'node:crypto';
import type { Prisma } from '@nohemi/db';
import { dec, domainError } from '@nohemi/domain-core';
import { RechazoTransaccion, type Transaccion } from '../../inventario/infraestructura/motor-kardex';
import { hashCodigo, medidasEntrega, numeroDocumento } from '../dominio/entregas';

export interface DatosOrdenSalida {
  readonly tipo: 'RETIRO_INMEDIATO' | 'RETIRO_PARCIAL' | 'DOMICILIO';
  readonly facturaId: string;
  readonly ordenAlistamientoId: string;
  readonly valeRetiroId: string | null;
  readonly direccionId: string | null;
  readonly lineas: readonly { readonly facturaLineaId: string; readonly productoId: string; readonly cantidad: string }[];
}

/**
 * Crea la orden de salida de lo alistado, lista en la zona de entrega (CARGADO): numerada
 * OS-000001, con la huella de su código de un solo uso (CB-07) y, para el reparto, el peso y el
 * volumen calculados desde el maestro de productos (RF-16). Se usa dentro de una transacción.
 */
export async function crearOrdenSalida(tx: Transaccion, d: DatosOrdenSalida, codigo: (salidaId: string, numero: string) => string): Promise<{ id: string; numero: string }> {
  const lineas = d.lineas.filter((l) => dec(l.cantidad).gt(0));
  const productos = await tx.producto.findMany({
    where: { id: { in: [...new Set(lineas.map((l) => l.productoId))] } },
    select: { id: true, peso_kg_base: true, volumen_m3_base: true },
  });
  const medidas = new Map(productos.map((p) => [p.id, p]));
  const m = medidasEntrega(
    lineas.map((l) => ({
      cantidad: l.cantidad,
      pesoKgBase: medidas.get(l.productoId)?.peso_kg_base.toString() ?? '0',
      volumenM3Base: medidas.get(l.productoId)?.volumen_m3_base.toString() ?? '0',
    })),
  );
  const [{ n }] = await tx.$queryRaw<[{ n: bigint }]>`SELECT nextval('orden_salida_seq') AS n`;
  const id = randomUUID();
  const numero = numeroDocumento('OS', n);
  const data: Prisma.OrdenSalidaUncheckedCreateInput = {
    id,
    numero,
    tipo: d.tipo,
    factura_id: d.facturaId,
    vale_retiro_id: d.valeRetiroId,
    orden_alistamiento_id: d.ordenAlistamientoId,
    direccion_id: d.direccionId,
    estado: 'CARGADO',
    qr_token_hash: hashCodigo(codigo(id, numero)),
    peso_kg: m.pesoKg,
    volumen_m3: m.volumenM3,
    orden_salida_lineas: { create: lineas.map((l) => ({ factura_linea_id: l.facturaLineaId, cantidad_base: l.cantidad })) },
  };
  await tx.ordenSalida.create({ data });
  return { id, numero };
}

/**
 * Lo entregado sale del físico y de la custodia, nunca más de lo que hay en custodia (RF-15). La
 * factura y la custodia registran lo entregado; un kit, en la proporción de su componente menos
 * entregado. Sin `cantidades` se entrega todo lo de la orden; con ellas, lo indicado por línea
 * (prueba de entrega parcial). Se usa dentro de una transacción.
 */
export async function descargarEntrega(
  tx: Transaccion,
  d: { readonly salidaId: string; readonly usuarioId: string; readonly valeRetiroId: string | null; readonly cantidades?: ReadonlyMap<string, string> },
): Promise<void> {
  const lineas = await tx.ordenSalidaLinea.findMany({
    where: { orden_salida_id: d.salidaId },
    select: { id: true, factura_linea_id: true, cantidad_base: true, factura_linea: { select: { producto_id: true, bodega_id: true, kit_linea_padre_id: true } } },
  });
  const padres = new Set<string>();
  for (const l of lineas) {
    const q = d.cantidades ? (d.cantidades.get(l.id) ?? '0') : l.cantidad_base.toString();
    await tx.ordenSalidaLinea.update({ where: { id: l.id }, data: { cantidad_entregada_base: q } });
    if (dec(q).lte(0)) continue;
    const n = await tx.$executeRaw`
      UPDATE "inventario_saldo" SET "custodia" = "custodia" - ${q}::numeric, "fisico" = "fisico" - ${q}::numeric, "actualizado_en" = now()
      WHERE "producto_id" = ${l.factura_linea.producto_id}::uuid AND "bodega_id" = ${l.factura_linea.bodega_id}::uuid AND "custodia" >= ${q}::numeric`;
    if (n !== 1) throw new RechazoTransaccion(domainError('CUSTODIA_EXCEDIDA', 'El saldo en custodia de la bodega no alcanza: revise la conciliación'));
    await tx.$executeRaw`UPDATE "custodia_saldo" SET "cantidad_entregada" = "cantidad_entregada" + ${q}::numeric, "actualizado_en" = now() WHERE "factura_linea_id" = ${l.factura_linea_id}::uuid`;
    await tx.$executeRaw`UPDATE "factura_linea" SET "cantidad_entregada_base" = "cantidad_entregada_base" + ${q}::numeric WHERE "id" = ${l.factura_linea_id}::uuid`;
    const custodia = await tx.custodiaSaldo.findUniqueOrThrow({ where: { factura_linea_id: l.factura_linea_id }, select: { id: true } });
    await tx.movimientoCustodia.create({ data: { custodia_saldo_id: custodia.id, tipo: 'RETIRO', cantidad: q, vale_retiro_id: d.valeRetiroId, usuario_id: d.usuarioId } });
    if (l.factura_linea.kit_linea_padre_id) padres.add(l.factura_linea.kit_linea_padre_id);
  }
  for (const p of padres) {
    await tx.$executeRaw`
      UPDATE "factura_linea" k SET "cantidad_entregada_base" = (
        SELECT LEAST(k."cantidad_base", floor(min(c."cantidad_entregada_base" * k."cantidad_base" / c."cantidad_base") * 10000) / 10000)
        FROM "factura_linea" c WHERE c."kit_linea_padre_id" = k."id")
      WHERE k."id" = ${p}::uuid`;
  }
}