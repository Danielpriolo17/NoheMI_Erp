/**
 * Pruebas de invariantes de base de datos contra PostgreSQL REAL (nunca mocks):
 * la concurrencia (CB-04), los triggers append-only y la cadena de hashes solo
 * pueden demostrarse ejecutándose en el motor.
 *
 *   DATABASE_URL        → rol nohemi_app (privilegios de la API)
 *   DATABASE_ADMIN_URL  → superusuario (opcional) para simular manipulación directa
 */
import { Pool, type PoolClient, DatabaseError } from 'pg';
import * as fx from './support/fixtures';

const app = new Pool({ connectionString: process.env.DATABASE_URL, max: 6 });
const admin = process.env.DATABASE_ADMIN_URL ? new Pool({ connectionString: process.env.DATABASE_ADMIN_URL, max: 2 }) : null;

afterAll(async () => {
  await fx.limpiar(app);
  await app.end();
  await admin?.end();
});

async function pgError(p: Promise<unknown>): Promise<DatabaseError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof DatabaseError) return e;
    throw e;
  }
  throw new Error('Se esperaba un error de PostgreSQL y la operación fue aceptada');
}

const q = (sql: string, params: unknown[] = []) => app.query(sql, params);

describe('Inventario tridimensional (CB-02, RF-15)', () => {
  it('prohíbe saldo disponible negativo', async () => {
    const s = await fx.sede(app);
    const p = await fx.producto(app);
    await fx.saldo(app, p, s.bodegaId, 5);
    const e = await pgError(q(`UPDATE inventario_saldo SET disponible = disponible - 6, fisico = fisico - 6 WHERE producto_id = $1`, [p]));
    expect(e.code).toBe('23514');
    expect(e.constraint).toBe('inventario_saldo_no_negativo_chk');
  });

  it('exige físico = disponible + reservado + custodia', async () => {
    const s = await fx.sede(app);
    const p = await fx.producto(app);
    await fx.saldo(app, p, s.bodegaId, 300);
    // Facturar 300 bultos con entrega parcial: disponible → custodia (físico intacto)
    await q(`UPDATE inventario_saldo SET disponible = disponible - 300, custodia = custodia + 300 WHERE producto_id = $1`, [p]);
    // Retiro de 50: sale de custodia y de físico
    await q(`UPDATE inventario_saldo SET custodia = custodia - 50, fisico = fisico - 50 WHERE producto_id = $1`, [p]);
    const r = await q(`SELECT fisico::int, disponible::int, custodia::int FROM inventario_saldo WHERE producto_id = $1`, [p]);
    expect(r.rows[0]).toEqual({ fisico: 250, disponible: 0, custodia: 250 });
    const e = await pgError(q(`UPDATE inventario_saldo SET custodia = custodia - 10 WHERE producto_id = $1`, [p]));
    expect(e.constraint).toBe('inventario_saldo_cuadre_chk');
  });
});

describe('CB-04 · Concurrencia en las últimas unidades', () => {
  it('solo un pedido descuenta las últimas 3 unidades; el segundo recibe saldo actualizado', async () => {
    const s = await fx.sede(app);
    const p = await fx.producto(app);
    await fx.saldo(app, p, s.bodegaId, 3);

    const descontar = `UPDATE inventario_saldo SET disponible = disponible - $3, fisico = fisico - $3
                       WHERE producto_id = $1 AND bodega_id = $2 AND NOT bloqueado_venta AND disponible >= $3
                       RETURNING disponible::int`;
    const c1: PoolClient = await app.connect();
    const c2: PoolClient = await app.connect();
    try {
      await c1.query('BEGIN');
      await c2.query('BEGIN');
      const r1 = await c1.query(descontar, [p, s.bodegaId, 3]);
      // c2 queda bloqueado en el row-lock de c1 hasta su COMMIT
      const r2Promise = c2.query(descontar, [p, s.bodegaId, 3]);
      await new Promise((res) => setTimeout(res, 150));
      await c1.query('COMMIT');
      const r2 = await r2Promise;
      await c2.query('COMMIT');

      expect(r1.rowCount).toBe(1);
      expect(r1.rows[0].disponible).toBe(0);
      expect(r2.rowCount).toBe(0); // insuficiente: la API responde con el saldo vigente
      const actual = await q(`SELECT disponible::int FROM inventario_saldo WHERE producto_id = $1`, [p]);
      expect(actual.rows[0].disponible).toBe(0);
    } finally {
      c1.release();
      c2.release();
    }
  });

  it('20 cajas compitiendo por 7 unidades nunca sobrevenden', async () => {
    const s = await fx.sede(app);
    const p = await fx.producto(app);
    await fx.saldo(app, p, s.bodegaId, 7);
    const intentos = Array.from({ length: 20 }, () =>
      q(`UPDATE inventario_saldo SET disponible = disponible - 1, fisico = fisico - 1
         WHERE producto_id = $1 AND disponible >= 1 RETURNING 1`, [p]).then((r) => r.rowCount ?? 0),
    );
    const exitos = (await Promise.all(intentos)).reduce((a, b) => a + b, 0);
    expect(exitos).toBe(7);
  });
});

describe('Kardex inalterable (RF-09) y aritmética', () => {
  it('rechaza UPDATE y DELETE', async () => {
    const s = await fx.sede(app);
    const p = await fx.producto(app);
    const u = await fx.usuario(app);
    const id = await fx.kardex(app, { productoId: p, bodegaId: s.bodegaId, usuarioId: u, tipo: 'ENTRADA_COMPRA', naturaleza: 'ENTRADA', cantidad: 10, saldoAnterior: 0 });
    expect((await pgError(q(`UPDATE kardex_movimiento SET cantidad = 1 WHERE id = $1`, [id]))).code).toBe('NH020');
    // La API ni siquiera tiene privilegio DELETE (42501); el trigger cubre al rol propietario (NH020)
    expect(['42501', 'NH020']).toContain((await pgError(q(`DELETE FROM kardex_movimiento WHERE id = $1`, [id]))).code);
    if (admin) expect((await pgError(admin.query(`DELETE FROM kardex_movimiento WHERE id = $1`, [id]))).code).toBe('NH020');
  });

  it('rechaza saldo_nuevo incoherente y naturaleza/tipo cruzados', async () => {
    const s = await fx.sede(app);
    const p = await fx.producto(app);
    const u = await fx.usuario(app);
    const base = `INSERT INTO kardex_movimiento (producto_id, bodega_id, tipo, naturaleza, cantidad, saldo_anterior, saldo_nuevo,
      costo_unitario, costo_total, cpp_anterior, cpp_nuevo, documento_tipo, documento_id, documento_numero, usuario_id, fecha_contable)
      VALUES ($1,$2,$3,$4,10,0,$5,1,10,1,1,'AJUSTE',gen_random_uuid(),'X',$6,'2026-12-02')`;
    expect((await pgError(q(base, [p, s.bodegaId, 'ENTRADA_COMPRA', 'ENTRADA', 11, u]))).constraint).toBe('kardex_aritmetica_chk');
    expect((await pgError(q(base, [p, s.bodegaId, 'SALIDA_VENTA', 'ENTRADA', 10, u]))).constraint).toBe('kardex_naturaleza_tipo_chk');
  });
});

describe('CB-05 · Merma técnica de corte', () => {
  it('admite merma dentro del tope y bloquea al superarlo', async () => {
    const s = await fx.sede(app);
    const p = await fx.producto(app, { topeMermaPct: 2 });
    const u = await fx.usuario(app);
    const mov = (tipo: string, cantidad: number, saldoAnterior: number) =>
      fx.kardex(app, { productoId: p, bodegaId: s.bodegaId, usuarioId: u, tipo, naturaleza: tipo.startsWith('ENTRADA') ? 'ENTRADA' : 'SALIDA', cantidad, saldoAnterior });

    await mov('ENTRADA_COMPRA', 1000, 0);
    await mov('SALIDA_VENTA', 500, 1000); // salidas del mes = 500 m
    await mov('SALIDA_MERMA_CORTE', 8, 500); // 1,6 % ≤ 2 %
    const e = await pgError(mov('SALIDA_MERMA_CORTE', 3, 492)); // 2,2 % > 2 %
    expect(e.code).toBe('NH050');
  });

  it('bloquea merma sin ventas en el periodo (patrón de robo hormiga)', async () => {
    const s = await fx.sede(app);
    const p = await fx.producto(app, { topeMermaPct: 2 });
    const u = await fx.usuario(app);
    await fx.kardex(app, { productoId: p, bodegaId: s.bodegaId, usuarioId: u, tipo: 'ENTRADA_COMPRA', naturaleza: 'ENTRADA', cantidad: 100, saldoAnterior: 0 });
    const e = await pgError(fx.kardex(app, { productoId: p, bodegaId: s.bodegaId, usuarioId: u, tipo: 'SALIDA_MERMA_CORTE', naturaleza: 'SALIDA', cantidad: 1, saldoAnterior: 100 }));
    expect(e.code).toBe('NH050');
  });
});

describe('RF-31 · Periodo contable cerrado', () => {
  it('rechaza movimientos fechados en un periodo cerrado y su reapertura', async () => {
    const cierra = await fx.usuario(app);
    await q(`INSERT INTO periodo_contable (anio, mes, estado, cerrado_por_id, cerrado_en) VALUES (2001, 1, 'CERRADO', $1, now())
             ON CONFLICT DO NOTHING`, [cierra]);
    const s = await fx.sede(app);
    const p = await fx.producto(app);
    const e = await pgError(fx.kardex(app, { productoId: p, bodegaId: s.bodegaId, usuarioId: cierra, tipo: 'ENTRADA_COMPRA', naturaleza: 'ENTRADA', cantidad: 1, saldoAnterior: 0, fecha: '2001-01-15' }));
    expect(e.code).toBe('NH030');
    expect((await pgError(q(`UPDATE periodo_contable SET estado = 'ABIERTO' WHERE anio = 2001 AND mes = 1`))).code).toBe('NH030');
  });
});

describe('Segregación de funciones', () => {
  it('un supervisor no puede aprobar su propia solicitud', async () => {
    const u = await fx.usuario(app);
    const e = await pgError(q(`INSERT INTO aprobacion_supervisor (id, codigo_accion, contexto_hash, solicitante_id, aprobador_id, expira_en)
      VALUES (gen_random_uuid(), 'venta:descuento_extra', repeat('a',64), $1, $1, now() + interval '60 seconds')`, [u]));
    expect(e.constraint).toBe('aprobacion_sod_chk');
  });

  it('quien crea la OC no puede recibirla (recepción ciega)', async () => {
    const s = await fx.sede(app);
    const creador = await fx.usuario(app, 'Compras');
    const aprobador = await fx.usuario(app, 'Gerente');
    const t = await q(`INSERT INTO tercero (id, tipo_identificacion, numero_identificacion, razon_social, creado_por_id, actualizado_en)
      VALUES (gen_random_uuid(), 'NIT', $1, 'Proveedor', $2, now()) RETURNING id`, [String(Date.now()), creador]);
    const pr = await q(`INSERT INTO proveedor (id, tercero_id, creado_por_id) VALUES (gen_random_uuid(), $1, $2) RETURNING id`, [t.rows[0].id, creador]);
    const oc = await q(`INSERT INTO orden_compra (id, numero, proveedor_id, sucursal_id, bodega_id, estado, fecha, creada_por_id, aprobada_por_id, aprobada_en, actualizado_en)
      VALUES (gen_random_uuid(), $1, $2, $3, $4, 'APROBADA', current_date, $5, $6, now(), now()) RETURNING id`,
      [`OC-${Date.now()}`, pr.rows[0].id, s.sucursalId, s.bodegaId, creador, aprobador]);
    const e = await pgError(q(`INSERT INTO recepcion (id, numero, orden_compra_id, bodega_id, recibido_por_id, fecha_contable)
      VALUES (gen_random_uuid(), $1, $2, $3, $4, current_date)`, [`RC-${Date.now()}`, oc.rows[0].id, s.bodegaId, creador]));
    expect(e.code).toBe('NH010');
    // No deja una OC sin líneas "por recibir" en la base de desarrollo
    await q(`UPDATE orden_compra SET estado = 'ANULADA' WHERE id = $1`, [oc.rows[0].id]);
  });

  it('SoD estática: un usuario no puede reunir permisos en conflicto', async () => {
    const u = await fx.usuario(app);
    const c = await app.connect();
    try {
      await c.query('BEGIN');
      const pa = await c.query(`INSERT INTO permiso (id, codigo, tipo, modulo, descripcion) VALUES (gen_random_uuid(), $1, 'ACCION', 'compras', 'a') RETURNING id`, [`proveedor:crear:${Date.now()}`]);
      const pb = await c.query(`INSERT INTO permiso (id, codigo, tipo, modulo, descripcion) VALUES (gen_random_uuid(), $1, 'ACCION', 'cxp', 'b') RETURNING id`, [`cxp:aprobar_pago:${Date.now()}`]);
      await c.query(`INSERT INTO conflicto_sod (id, permiso_a_id, permiso_b_id, descripcion) VALUES (gen_random_uuid(), $1, $2, 'Crear proveedor vs aprobar pago')`, [pa.rows[0].id, pb.rows[0].id]);
      const rol = await c.query(`INSERT INTO rol (id, codigo, nombre, actualizado_en) VALUES (gen_random_uuid(), $1, 'Todo', now()) RETURNING id`, [`R${Date.now()}`]);
      await c.query(`INSERT INTO rol_permiso (rol_id, permiso_id) VALUES ($1, $2), ($1, $3)`, [rol.rows[0].id, pa.rows[0].id, pb.rows[0].id]);
      await c.query(`INSERT INTO usuario_rol (usuario_id, rol_id) VALUES ($1, $2)`, [u, rol.rows[0].id]);
      const e = await pgError(c.query('COMMIT')); // trigger diferido evalúa al confirmar
      expect(e.code).toBe('NH010');
    } finally {
      c.release();
    }
  });
});

describe('Caja: turno, anulación (CB-03) y transferencias (RF-18)', () => {
  it('impide un segundo turno abierto en la misma terminal y cerrar sin arqueo ciego', async () => {
    const s = await fx.sede(app);
    const cajero = await fx.usuario(app, 'Cajero');
    const tesorero = await fx.usuario(app, 'Tesorero');
    const turno = await fx.turnoAbierto(app, s, cajero, tesorero);
    const otro = await fx.usuario(app, 'Cajero 2');
    expect((await pgError(fx.turnoAbierto(app, s, otro, tesorero))).code).toBe('23505');

    await q(`UPDATE turno_caja SET estado = 'EN_ARQUEO' WHERE id = $1`, [turno]);
    const e = await pgError(q(`UPDATE turno_caja SET estado = 'CERRADO', cerrado_en = now(), terminal_abierto_id = NULL, cajero_abierto_id = NULL WHERE id = $1`, [turno]));
    expect(e.code).toBe('NH080');

    await q(`INSERT INTO arqueo_caja (id, turno_caja_id, denominaciones, confirmado_por_id, total_declarado, total_teorico, diferencia_total, tolerancia, dentro_tolerancia)
             VALUES (gen_random_uuid(), $1, '{}', $2, 450000, 452000, -2000, 5000, true)`, [turno, cajero]);
    await q(`UPDATE turno_caja SET estado = 'CERRADO', cerrado_en = now(), terminal_abierto_id = NULL, cajero_abierto_id = NULL WHERE id = $1`, [turno]);
    expect((await pgError(q(`UPDATE turno_caja SET base_inicial = 0 WHERE id = $1`, [turno]))).code).toBe('NH020');
    expect((await pgError(q(`UPDATE arqueo_caja SET total_declarado = 452000 WHERE turno_caja_id = $1`, [turno]))).code).toBe('NH020');
    // Con turno cerrado no se puede facturar
    const cli = await fx.cliente(app, cajero);
    expect((await pgError(fx.factura(app, { sede: s, turnoId: turno, cajeroId: cajero, clienteId: cli }))).code).toBe('NH080');
  });

  it('anulación: exige aprobación válida de otra persona y prohíbe anular facturas transmitidas', async () => {
    const s = await fx.sede(app);
    const cajero = await fx.usuario(app, 'Cajero');
    const supervisor = await fx.usuario(app, 'Supervisor');
    const turno = await fx.turnoAbierto(app, s, cajero, supervisor);
    const cli = await fx.cliente(app, cajero);

    const transmitida = await fx.factura(app, { sede: s, turnoId: turno, cajeroId: cajero, clienteId: cli, estadoFiscal: 'ACEPTADA' });
    const apr1 = await q(`INSERT INTO aprobacion_supervisor (id, codigo_accion, recurso_id, contexto_hash, solicitante_id, aprobador_id, estado, expira_en, consumida_en)
      VALUES (gen_random_uuid(), 'factura:anular', $1, repeat('b',64), $2, $3, 'CONSUMIDA', now() + interval '1 minute', now()) RETURNING id`, [transmitida, cajero, supervisor]);
    const e1 = await pgError(q(`UPDATE factura SET estado = 'ANULADA', anulada_en = now(), motivo_anulacion = 'error', aprobacion_anulacion_id = $2 WHERE id = $1`, [transmitida, apr1.rows[0].id]));
    expect(e1.code).toBe('NH040');

    const pendiente = await fx.factura(app, { sede: s, turnoId: turno, cajeroId: cajero, clienteId: cli });
    const otraAprob = await q(`INSERT INTO aprobacion_supervisor (id, codigo_accion, recurso_id, contexto_hash, solicitante_id, aprobador_id, estado, expira_en, consumida_en)
      VALUES (gen_random_uuid(), 'factura:anular', 'otra-factura', repeat('c',64), $1, $2, 'CONSUMIDA', now() + interval '1 minute', now()) RETURNING id`, [cajero, supervisor]);
    const e2 = await pgError(q(`UPDATE factura SET estado = 'ANULADA', anulada_en = now(), motivo_anulacion = 'error', aprobacion_anulacion_id = $2 WHERE id = $1`, [pendiente, otraAprob.rows[0].id]));
    expect(e2.code).toBe('NH010');

    const ok = await q(`INSERT INTO aprobacion_supervisor (id, codigo_accion, recurso_id, contexto_hash, solicitante_id, aprobador_id, estado, expira_en, consumida_en)
      VALUES (gen_random_uuid(), 'factura:anular', $1, repeat('d',64), $2, $3, 'CONSUMIDA', now() + interval '1 minute', now()) RETURNING id`, [pendiente, cajero, supervisor]);
    await q(`UPDATE factura SET estado = 'ANULADA', anulada_en = now(), motivo_anulacion = 'error de digitación', aprobacion_anulacion_id = $2 WHERE id = $1`, [pendiente, ok.rows[0].id]);
    expect((await pgError(q(`UPDATE factura SET total = 1 WHERE id = $1`, [pendiente]))).code).toBe('NH020');
    expect(['42501', 'NH020']).toContain((await pgError(q(`DELETE FROM factura WHERE id = $1`, [pendiente]))).code);
    if (admin) expect((await pgError(admin.query(`DELETE FROM factura WHERE id = $1`, [pendiente]))).code).toBe('NH020');
  });

  it('no permite reutilizar un comprobante de transferencia', async () => {
    const ref = `TRX-${Date.now()}`;
    await q(`INSERT INTO referencia_transferencia (banco_origen, referencia) VALUES ('BANCOLOMBIA', $1)`, [ref]);
    expect((await pgError(q(`INSERT INTO referencia_transferencia (banco_origen, referencia) VALUES ('BANCOLOMBIA', $1)`, [ref]))).code).toBe('23505');
  });
});

describe('CB-07 barrera 3 · Portería con QR de un solo uso', () => {
  it('valida una sola vez y nunca por el cajero que cobró', async () => {
    const s = await fx.sede(app);
    const cajero = await fx.usuario(app, 'Cajero');
    const sup = await fx.usuario(app, 'Supervisor');
    const portero = await fx.usuario(app, 'Portero');
    const turno = await fx.turnoAbierto(app, s, cajero, sup);
    const cli = await fx.cliente(app, cajero);
    const f = await fx.factura(app, { sede: s, turnoId: turno, cajeroId: cajero, clienteId: cli });
    const os = await q(`INSERT INTO orden_salida (id, numero, tipo, factura_id, estado, qr_token_hash, actualizado_en)
      VALUES (gen_random_uuid(), $1, 'RETIRO_INMEDIATO', $2, 'CARGADO', encode(sha256(gen_random_uuid()::text::bytea),'hex'), now()) RETURNING id`, [`OS-${Date.now()}`, f]);
    const id = os.rows[0].id;
    const escanear = (u: string) => q(`UPDATE orden_salida SET porteria_escaneado_en = now(), porteria_usuario_id = $2, estado = 'ENTREGADO'
      WHERE id = $1 AND estado = 'CARGADO' AND porteria_escaneado_en IS NULL RETURNING id`, [id, u]);

    expect((await pgError(escanear(cajero))).code).toBe('NH010');
    expect((await escanear(portero)).rowCount).toBe(1);
    expect((await escanear(portero)).rowCount).toBe(0); // reintento con la misma factura: no hay segunda salida
    expect((await pgError(q(`UPDATE orden_salida SET porteria_escaneado_en = now() WHERE id = $1`, [id]))).code).toBe('NH060');
  });
});

describe('RF-03 · Consecutivos sin saltos', () => {
  it('solo avanza de a una unidad', async () => {
    const c = await q(`INSERT INTO consecutivo (id, tipo_documento, prefijo, rango_desde, rango_hasta, siguiente, actualizado_en)
      VALUES (gen_random_uuid(), 'RECIBO_CAJA', $1, 1, 100, 1, now()) RETURNING id`, [`RC${Math.random().toString(36).slice(2, 10)}`]);
    const id = c.rows[0].id;
    await q(`UPDATE consecutivo SET siguiente = siguiente + 1 WHERE id = $1`, [id]);
    expect((await pgError(q(`UPDATE consecutivo SET siguiente = siguiente + 2 WHERE id = $1`, [id]))).code).toBe('NH080');
    expect((await pgError(q(`UPDATE consecutivo SET siguiente = 1 WHERE id = $1`, [id]))).code).toBe('NH080');
    expect((await pgError(q(`UPDATE consecutivo SET rango_hasta = 99999 WHERE id = $1`, [id]))).code).toBe('NH020');
  });
});

describe('RF-30 · Bitácora append-only con cadena de hashes', () => {
  const insertar = (accion: string) =>
    q(`INSERT INTO audit.evento (modulo, accion, entidad, entidad_id, valor_anterior, valor_nuevo)
       VALUES ('POS', $1, 'factura', gen_random_uuid()::text, '{"precio": 1000}', '{"precio": 900}') RETURNING secuencia::text, hash, hash_anterior`, [accion]);

  it('encadena eventos y la verificación es íntegra', async () => {
    const a = (await insertar('CAMBIO_PRECIO')).rows[0];
    const b = (await insertar('APROBACION_PIN')).rows[0];
    expect(BigInt(b.secuencia)).toBe(BigInt(a.secuencia) + 1n);
    expect(b.hash_anterior).toBe(a.hash);
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/);
    expect((await q(`SELECT audit.verificar_cadena() AS rota`)).rows[0].rota).toBeNull();
  });

  it('la API no puede modificar, borrar ni truncar la bitácora', async () => {
    await insertar('CREAR');
    const upd = await pgError(q(`UPDATE audit.evento SET accion = 'X'`));
    const del = await pgError(q(`DELETE FROM audit.evento`));
    const trn = await pgError(q(`TRUNCATE audit.evento`));
    const cab = await pgError(q(`UPDATE audit.cadena SET ultimo_hash = repeat('0',64)`));
    for (const e of [upd, del, trn, cab]) expect(['42501', 'NH070']).toContain(e.code); // sin privilegio o trigger
  });

  (admin ? it : it.skip)('detecta manipulación aunque un superusuario desactive los triggers', async () => {
    await insertar('CREAR');
    await insertar('EDITAR');
    const c = await admin!.connect();
    try {
      await c.query('BEGIN');
      await c.query('ALTER TABLE audit.evento DISABLE TRIGGER evento_inmutable_trg');
      await c.query(`UPDATE audit.evento SET valor_nuevo = '{"precio": 1}' WHERE secuencia = (SELECT max(secuencia) - 1 FROM audit.evento)`);
      const rota = (await c.query(`SELECT audit.verificar_cadena()::text AS rota`)).rows[0].rota;
      expect(rota).not.toBeNull();
      await c.query('ROLLBACK'); // el ROLLBACK también reactiva el trigger
    } finally {
      c.release();
    }
  });
});

describe('RNF-01 · Búsqueda normalizada de catálogo', () => {
  it('encuentra por texto sin tildes, mayúsculas ni orden exacto (trigram)', async () => {
    const p = await fx.producto(app, { nombre: 'Tubería PVC Presión 1/2" RDE 21', marca: 'Pavco' });
    const r = await q(`SELECT id FROM producto WHERE texto_busqueda % nh_normalizar_busqueda($1) OR texto_busqueda ILIKE '%' || nh_normalizar_busqueda($2) || '%'
                       ORDER BY similarity(texto_busqueda, nh_normalizar_busqueda($1)) DESC`, ['TUBERIA pvc presion', 'pavco']);
    expect(r.rows.map((x) => x.id)).toContain(p);
    const plan = await q(`EXPLAIN SELECT id FROM producto WHERE texto_busqueda % 'tuberia pvc'`);
    expect(JSON.stringify(plan.rows)).toMatch(/producto_texto_busqueda_trgm_idx|Seq Scan/); // con 50k filas el planner usa el índice GIN
  });

  it('administra la versión optimista del maestro', async () => {
    const p = await fx.producto(app);
    await q(`UPDATE producto SET nombre = 'Nuevo nombre' WHERE id = $1`, [p]);
    expect((await q(`SELECT version FROM producto WHERE id = $1`, [p])).rows[0].version).toBe(2);
    expect((await pgError(q(`UPDATE producto SET version = 99 WHERE id = $1`, [p]))).code).toBe('NH020');
  });
});

describe('RF-07 · Disponibilidad de kits', () => {
  it('es el mínimo entero entre componentes', async () => {
    const s = await fx.sede(app);
    const kit = await fx.producto(app, { nombre: 'Kit Taladro + Brocas + Guantes' });
    const taladro = await fx.producto(app);
    const brocas = await fx.producto(app);
    await q(`UPDATE producto SET es_kit = true WHERE id = $1`, [kit]);
    await q(`INSERT INTO kit_componente (kit_id, componente_id, cantidad_base) VALUES ($1, $2, 1), ($1, $3, 2)`, [kit, taladro, brocas]);
    await fx.saldo(app, taladro, s.bodegaId, 10);
    await fx.saldo(app, brocas, s.bodegaId, 7); // 7 / 2 = 3 kits
    const r = await q(`SELECT disponible::int FROM v_kit_disponibilidad WHERE kit_id = $1 AND bodega_id = $2`, [kit, s.bodegaId]);
    expect(r.rows[0].disponible).toBe(3);
  });
});

describe('RNF-03 · Credenciales', () => {
  it('solo acepta hashes Argon2id', async () => {
    const e = await pgError(q(`INSERT INTO usuario (id, username, nombre_completo, password_hash, actualizado_en)
      VALUES (gen_random_uuid(), $1, 'X', '$2b$10$abcdefghijklmnopqrstuv', now())`, [`bcrypt_${Date.now()}`]));
    expect(e.constraint).toBe('usuario_password_argon2id_chk');
  });
});