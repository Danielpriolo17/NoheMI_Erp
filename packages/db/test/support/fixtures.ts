import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';

/** Hash Argon2id con formato PHC válido (solo fixtures: no corresponde a ninguna clave real). */
export const FAKE_ARGON2ID = '$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHQ$aGFzaGhhc2hoYXNoaGFzaA';

const sfx = (): string => randomUUID().slice(0, 8).toUpperCase();

type Q = Pick<PoolClient, 'query'>;

/** Lo que crean los fixtures: al terminar las pruebas se inactiva (nada se borra). */
export const creados = { productos: [] as string[], categorias: [] as string[], sucursales: [] as string[], bodegas: [] as string[], terminales: [] as string[] };

/** Inactiva lo creado para que no aparezca en el catálogo, las listas de precios ni las sedes. */
export async function limpiar(db: Q): Promise<void> {
  const inactivar = async (tabla: string, ids: string[]) => {
    if (ids.length) await db.query(`UPDATE ${tabla} SET estado = 'INACTIVO' WHERE id = ANY($1::uuid[]) AND estado = 'ACTIVO'`, [ids]);
  };
  await inactivar('producto', creados.productos);
  await inactivar('categoria', creados.categorias);
  await inactivar('terminal', creados.terminales);
  await inactivar('bodega', creados.bodegas);
  await inactivar('sucursal', creados.sucursales);
}

async function one<T extends Record<string, unknown>>(db: Q, sql: string, params: unknown[]): Promise<T> {
  const res = await db.query<T>(sql, params);
  const row = res.rows[0];
  if (!row) throw new Error(`Fixture sin fila: ${sql}`);
  return row;
}

export async function usuario(db: Q, nombre = 'Usuario'): Promise<string> {
  const r = await one<{ id: string }>(
    db,
    `INSERT INTO usuario (id, username, nombre_completo, password_hash, actualizado_en)
     VALUES (gen_random_uuid(), $1, $2, $3, now()) RETURNING id`,
    [`u_${sfx()}`, nombre, FAKE_ARGON2ID],
  );
  return r.id;
}

export interface Sede {
  sucursalId: string;
  bodegaId: string;
  terminalId: string;
}

export async function sede(db: Q): Promise<Sede> {
  const s = await one<{ id: string }>(
    db,
    `INSERT INTO sucursal (id, codigo, nombre, actualizado_en) VALUES (gen_random_uuid(), $1, 'Sede', now()) RETURNING id`,
    [`S${sfx()}`],
  );
  const b = await one<{ id: string }>(
    db,
    `INSERT INTO bodega (id, sucursal_id, codigo, nombre, tipo, permite_facturacion, actualizado_en)
     VALUES (gen_random_uuid(), $1, $2, 'Mostrador', 'MOSTRADOR', true, now()) RETURNING id`,
    [s.id, `B${sfx()}`],
  );
  const t = await one<{ id: string }>(
    db,
    `INSERT INTO terminal (id, codigo, nombre, tipo, sucursal_id, bodega_descarga_id, actualizado_en)
     VALUES (gen_random_uuid(), $1, 'Caja 1', 'POS', $2, $3, now()) RETURNING id`,
    [`T${sfx()}`, s.id, b.id],
  );
  creados.sucursales.push(s.id);
  creados.bodegas.push(b.id);
  creados.terminales.push(t.id);
  return { sucursalId: s.id, bodegaId: b.id, terminalId: t.id };
}

export async function producto(
  db: Q,
  opts: { nombre?: string; topeMermaPct?: number; marca?: string } = {},
): Promise<string> {
  const cat = await one<{ id: string }>(
    db,
    `INSERT INTO categoria (id, codigo, nombre, tope_merma_pct) VALUES (gen_random_uuid(), $1, 'Cat', $2) RETURNING id`,
    [`C${sfx()}`, opts.topeMermaPct ?? 0],
  );
  // La unidad «M» (metro, 2 decimales) de la semilla: no se crean unidades de prueba
  const um = await one<{ id: string }>(db, `SELECT id FROM unidad_medida WHERE codigo = 'M'`, []);
  let marcaId: string | null = null;
  if (opts.marca) {
    marcaId = (await one<{ id: string }>(db, `INSERT INTO marca (id, nombre) VALUES (gen_random_uuid(), $1) RETURNING id`, [
      `${opts.marca} ${sfx()}`,
    ])).id;
  }
  const p = await one<{ id: string }>(
    db,
    `INSERT INTO producto (id, sku, nombre, categoria_id, unidad_base_id, marca_id, cpp, actualizado_en)
     VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, 1000, now()) RETURNING id`,
    [`SKU-${sfx()}`, opts.nombre ?? 'Producto de prueba', cat.id, um.id, marcaId],
  );
  creados.categorias.push(cat.id);
  creados.productos.push(p.id);
  return p.id;
}

export async function saldo(db: Q, productoId: string, bodegaId: string, disponible: number): Promise<void> {
  await db.query(
    `INSERT INTO inventario_saldo (producto_id, bodega_id, fisico, disponible, actualizado_en)
     VALUES ($1, $2, $3, $3, now())`,
    [productoId, bodegaId, disponible],
  );
}

export async function kardex(
  db: Q,
  p: {
    productoId: string;
    bodegaId: string;
    usuarioId: string;
    tipo: string;
    naturaleza: 'ENTRADA' | 'SALIDA';
    cantidad: number;
    saldoAnterior: number;
    fecha?: string;
  },
): Promise<string> {
  const nuevo = p.naturaleza === 'ENTRADA' ? p.saldoAnterior + p.cantidad : p.saldoAnterior - p.cantidad;
  const r = await one<{ id: string }>(
    db,
    `INSERT INTO kardex_movimiento (producto_id, bodega_id, tipo, naturaleza, cantidad, saldo_anterior, saldo_nuevo,
       costo_unitario, costo_total, cpp_anterior, cpp_nuevo, documento_tipo, documento_id, documento_numero,
       usuario_id, fecha_contable)
     VALUES ($1,$2,$3,$4,$5,$6,$7,1000,$8,1000,1000,'AJUSTE',gen_random_uuid(),'AJ-1',$9,$10) RETURNING id::text`,
    [p.productoId, p.bodegaId, p.tipo, p.naturaleza, p.cantidad, p.saldoAnterior, nuevo, p.cantidad * 1000, p.usuarioId, p.fecha ?? '2026-12-02'],
  );
  return r.id;
}

export async function turnoAbierto(db: Q, s: Sede, cajeroId: string, entregaId: string): Promise<string> {
  const r = await one<{ id: string }>(
    db,
    `INSERT INTO turno_caja (id, terminal_id, cajero_id, sucursal_id, base_inicial, base_entregada_por_id,
       terminal_abierto_id, cajero_abierto_id)
     VALUES (gen_random_uuid(), $1, $2, $3, 200000, $4, $1, $2) RETURNING id`,
    [s.terminalId, cajeroId, s.sucursalId, entregaId],
  );
  return r.id;
}

export async function cliente(db: Q, creadorId: string): Promise<string> {
  const t = await one<{ id: string }>(
    db,
    `INSERT INTO tercero (id, tipo_identificacion, numero_identificacion, razon_social, creado_por_id, actualizado_en)
     VALUES (gen_random_uuid(), 'CC', $1, 'Cliente Mostrador', $2, now()) RETURNING id`,
    [sfx(), creadorId],
  );
  const lp = await one<{ id: string }>(
    db,
      // Inactiva desde el inicio: no aparece entre las listas de precios de la aplicación
    `INSERT INTO lista_precio (id, codigo, nombre, segmento, estado) VALUES (gen_random_uuid(), $1, 'Mostrador', 'MOSTRADOR', 'INACTIVO') RETURNING id`,
    [`LP${sfx()}`],
  );
  const c = await one<{ id: string }>(
    db,
    // Inactivo: el cliente de prueba no aparece en el directorio de clientes de la aplicación
    `INSERT INTO cliente (id, tercero_id, lista_precio_id, creado_por_id, estado, actualizado_en)
     VALUES (gen_random_uuid(), $1, $2, $3, 'INACTIVO', now()) RETURNING id`,
    [t.id, lp.id, creadorId],
  );
  return c.id;
}

export async function factura(
  db: Q,
  p: { sede: Sede; turnoId: string; cajeroId: string; clienteId: string; estadoFiscal?: string },
): Promise<string> {
  const pref = `F${sfx()}`.slice(0, 10);
  const cons = await one<{ id: string }>(
    db,
    `INSERT INTO consecutivo (id, tipo_documento, prefijo, terminal_id, rango_desde, rango_hasta, siguiente, actualizado_en)
     VALUES (gen_random_uuid(), 'TIRILLA_POS', $1, $2, 1, 1000, 2, now()) RETURNING id`,
    [pref, p.sede.terminalId],
  );
  const f = await one<{ id: string }>(
    db,
    `INSERT INTO factura (id, tipo, prefijo, numero, consecutivo_id, cliente_id, cajero_id, terminal_id, turno_caja_id,
       sucursal_id, fecha_contable, subtotal, impuestos, total, estado_fiscal)
     VALUES (gen_random_uuid(), 'POS', $1, 1, $2, $3, $4, $5, $6, $7, '2026-12-02', 100000, 19000, 119000, $8)
     RETURNING id`,
    [pref, cons.id, p.clienteId, p.cajeroId, p.sede.terminalId, p.turnoId, p.sede.sucursalId, p.estadoFiscal ?? 'PENDIENTE'],
  );
  return f.id;
}
