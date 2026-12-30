import { Prisma } from '@nohemi/db';
import type { DomainError } from '@nohemi/domain-core';
import type { DocumentoKardex, MovimientoPlaneado } from '../aplicacion/puertos';
import { type ResultadoMovimiento, type SaldoBodega, aplicarMovimiento } from '../dominio/kardex';

export type Transaccion = Prisma.TransactionClient;

/** Revierte la transacción llevando el error de dominio que la causó. */
export class RechazoTransaccion extends Error {
  constructor(readonly error: DomainError) {
    super(error.mensaje);
  }
}

const clave = (productoId: string, bodegaId: string) => `${productoId}|${bodegaId}`;

/**
 * Registra movimientos en el Kardex dentro de una transacción abierta (CB-04):
 *  1. bloquea los productos (FOR UPDATE, en orden de id → sin interbloqueos): serializa el CPP;
 *  2. crea, si faltan, y bloquea los saldos producto × bodega;
 *  3. aplica cada movimiento con el dominio, en orden, encadenando saldos y CPP;
 *  4. inserta las filas del Kardex (inalterables) y actualiza saldos y CPP.
 * Si un movimiento no procede, lanza RechazoTransaccion y la transacción se revierte entera.
 */
export async function registrarMovimientos(tx: Transaccion, doc: DocumentoKardex, movimientos: readonly MovimientoPlaneado[]): Promise<ResultadoMovimiento[]> {
  if (movimientos.length === 0) return [];
  const productoIds = [...new Set(movimientos.map((m) => m.productoId))].sort();
  const pares = [...new Map(movimientos.map((m) => [clave(m.productoId, m.bodegaId), m])).values()];

  const productos = await tx.$queryRaw<{ id: string; sku: string; cpp: Prisma.Decimal }[]>`
    SELECT "id", "sku", "cpp" FROM "producto" WHERE "id" = ANY(${productoIds}::uuid[]) ORDER BY "id" FOR UPDATE`;
  if (productos.length !== productoIds.length) throw new RechazoTransaccion({ codigo: 'NO_ENCONTRADO', mensaje: 'Uno de los productos del movimiento no existe' });

  for (const p of pares) {
    await tx.$executeRaw`
      INSERT INTO "inventario_saldo" ("producto_id", "bodega_id", "actualizado_en")
      VALUES (${p.productoId}::uuid, ${p.bodegaId}::uuid, now()) ON CONFLICT DO NOTHING`;
  }
  const filas = await tx.$queryRaw<
    { producto_id: string; bodega_id: string; fisico: Prisma.Decimal; disponible: Prisma.Decimal; reservado: Prisma.Decimal; custodia: Prisma.Decimal; bloqueado_venta: boolean }[]
  >`
    SELECT "producto_id", "bodega_id", "fisico", "disponible", "reservado", "custodia", "bloqueado_venta"
    FROM "inventario_saldo" WHERE "producto_id" = ANY(${productoIds}::uuid[])
    ORDER BY "producto_id", "bodega_id" FOR UPDATE`;

  // El CPP pondera la existencia propia de toda la empresa
  const saldos = new Map<string, SaldoBodega>();
  const total = new Map<string, Prisma.Decimal>();
  for (const f of filas) {
    saldos.set(clave(f.producto_id, f.bodega_id), {
      fisico: f.fisico.toString(),
      disponible: f.disponible.toString(),
      reservado: f.reservado.toString(),
      custodia: f.custodia.toString(),
      bloqueadoVenta: f.bloqueado_venta,
    });
    total.set(f.producto_id, (total.get(f.producto_id) ?? new Prisma.Decimal(0)).plus(f.disponible).plus(f.reservado));
  }
  const costo = new Map(productos.map((p) => [p.id, { sku: p.sku, cpp: p.cpp.toString(), existenciaTotal: (total.get(p.id) ?? 0).toString() }]));

  const resultados: ResultadoMovimiento[] = [];
  for (const m of movimientos) {
    const k = clave(m.productoId, m.bodegaId);
    const producto = costo.get(m.productoId) as { sku: string; cpp: string; existenciaTotal: string };
    const r = aplicarMovimiento(saldos.get(k) as SaldoBodega, producto, {
      naturaleza: m.naturaleza,
      cantidad: m.cantidad,
      ...(m.costoUnitario === undefined ? {} : { costoUnitario: m.costoUnitario }),
      ...(m.aCustodia ? { aCustodia: true } : {}),
    });
    if (!r.ok) throw new RechazoTransaccion(r.error);
    saldos.set(k, r.value.saldo);
    costo.set(m.productoId, { ...producto, cpp: r.value.cppNuevo, existenciaTotal: r.value.existenciaTotalNueva });
    resultados.push(r.value);
  }

  const fecha = new Date(`${doc.fechaContable}T00:00:00Z`);
  await tx.kardexMovimiento.createMany({
    data: movimientos.map((m, i) => {
      const r = resultados[i] as ResultadoMovimiento;
      return {
        producto_id: m.productoId,
        bodega_id: m.bodegaId,
        tipo: m.tipo,
        naturaleza: m.naturaleza,
        cantidad: m.cantidad,
        saldo_anterior: r.saldoAnterior,
        saldo_nuevo: r.saldoNuevo,
        costo_unitario: r.costoUnitario,
        costo_total: r.costoTotal,
        cpp_anterior: r.cppAnterior,
        cpp_nuevo: r.cppNuevo,
        documento_tipo: doc.tipo,
        documento_id: doc.id,
        documento_numero: doc.numero,
        usuario_id: doc.usuarioId,
        terminal_id: doc.terminalId,
        fecha_contable: fecha,
      };
    }),
  });

  for (const [k, s] of saldos) {
    const [productoId, bodegaId] = k.split('|') as [string, string];
    if (!movimientos.some((m) => m.productoId === productoId && m.bodegaId === bodegaId)) continue;
    await tx.inventarioSaldo.update({
      where: { producto_id_bodega_id: { producto_id: productoId, bodega_id: bodegaId } },
      data: { fisico: s.fisico, disponible: s.disponible, reservado: s.reservado, custodia: s.custodia },
    });
  }
  for (const [productoId, c] of costo) {
    // El último costo solo lo fija una compra; el CPP lo mueve cualquier entrada valorizada
    const compra = [...movimientos].reverse().find((m) => m.productoId === productoId && m.tipo === 'ENTRADA_COMPRA');
    await tx.producto.update({
      where: { id: productoId },
      data: { cpp: c.cpp, ...(compra?.costoUnitario ? { costo_ultimo: compra.costoUnitario } : {}) },
    });
  }
  return resultados;
}