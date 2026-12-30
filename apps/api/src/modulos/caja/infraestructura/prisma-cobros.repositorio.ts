import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Prisma } from '@nohemi/db';
import type {
  DecisionConfirmacionValidada, EventoCarritoEntrada, FacturaDetalle, MedioPago, PagoPorConfirmar, SaldoFavorDisponible, VentasTurno,
} from '@nohemi/contracts';
import { CERO, type AsyncResult, type DomainError, type Result, cantidad, costoUnitario, dec, dinero, domainError, err, formatoNit, ok } from '@nohemi/domain-core';
import { traducirErrorBaseDatos } from '../../../comun/errores/errores-base-datos';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import type { NumeroAsignado } from '../../fiscal/aplicacion/emisor-numeracion';
import type { FiscalEscritura } from '../../fiscal/aplicacion/puertos';
import { PrismaFiscalEscritura } from '../../fiscal/infraestructura/prisma-fiscal.repositorio';
import type { MovimientoPlaneado } from '../../inventario/aplicacion/puertos';
import { RechazoTransaccion, type Transaccion, registrarMovimientos } from '../../inventario/infraestructura/motor-kardex';
import { conIva } from '../../ventas/dominio/cotizaciones';
import type { ClienteCobro, CobroNuevo, CobroRegistrado, CobrosRepositorio, ContextoCaja, FacturaPrevia, LineaCobro } from '../aplicacion/puertos-cobro';
import { estadoConfirmacion, ivaPorTarifa, numeroAlistamiento } from '../dominio/cobro';

/** Identificación con la que la DIAN reconoce al comprador no identificado. */
const NIT_CONSUMIDOR_FINAL = '222222222222';
const UNIDADES_PESO = new Set(['KG', 'G', 'LB']);
/** El consumidor final se muestra sin puntos de miles, como lo pide la DIAN. */
const identificacion = (numero: string, dv: string | null) => (numero === NIT_CONSUMIDOR_FINAL ? numero : formatoNit(numero, dv));

const rechazar = (codigo: DomainError['codigo'], mensaje: string, detalle?: Readonly<Record<string, string | number | boolean | null>>): never => {
  throw new RechazoTransaccion(domainError(codigo, mensaje, detalle));
};

/** Línea con inventario propio: una línea normal o un componente de kit. */
interface LineaInventario {
  readonly id: string;
  readonly productoId: string;
  readonly productoUnidadId: string;
  readonly bodegaId: string;
  readonly cantidadBase: string;
  readonly entregarAhoraBase: string;
  readonly padreId: string | null;
}

@Injectable()
export class PrismaCobrosRepositorio implements CobrosRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  private get db() {
    return this.prisma.cliente;
  }

  async contexto(terminalId: string, usuarioId: string): Promise<ContextoCaja | null> {
    const t = await this.db.turnoCaja.findFirst({
      where: { terminal_abierto_id: terminalId, cajero_id: usuarioId, estado: 'ABIERTO' },
      select: { id: true, terminal: { select: { id: true, codigo: true, sucursal_id: true, bodega_descarga_id: true } } },
    });
    return t
      ? { turnoId: t.id, terminalId: t.terminal.id, terminalCodigo: t.terminal.codigo, sucursalId: t.terminal.sucursal_id, bodegaDescargaId: t.terminal.bodega_descarga_id }
      : null;
  }

  async bodegasVenta(sucursalId: string) {
    const filas = await this.db.bodega.findMany({
      where: { sucursal_id: sucursalId, estado: 'ACTIVO', es_virtual: false, OR: [{ permite_facturacion: true }, { permite_despacho: true }] },
      select: { id: true, nombre: true, tipo: true, permite_facturacion: true },
      orderBy: { codigo: 'asc' },
    });
    const predeterminada = filas.find((b) => b.tipo === 'MOSTRADOR' && b.permite_facturacion) ?? filas[0];
    return filas.map((b) => ({ id: b.id, nombre: b.nombre, predeterminada: b.id === predeterminada?.id }));
  }

  private async clientePor(where: Prisma.ClienteWhereInput): Promise<ClienteCobro | null> {
    const c = await this.db.cliente.findFirst({
      where,
      include: {
        tercero: { select: { razon_social: true, numero_identificacion: true, dv: true } },
        cliente_direccions: { where: { estado: 'ACTIVO' }, select: { id: true, nombre_obra: true, direccion: true, ciudad: true }, orderBy: { nombre_obra: 'asc' } },
      },
    });
    if (!c) return null;
    return {
      id: c.id,
      razonSocial: c.tercero.razon_social,
      identificacion: identificacion(c.tercero.numero_identificacion, c.tercero.dv),
      activo: c.estado === 'ACTIVO',
      plazoDias: c.plazo_dias,
      consumidorFinal: c.tercero.numero_identificacion === NIT_CONSUMIDOR_FINAL,
      direcciones: c.cliente_direccions.map((d) => ({ id: d.id, nombre: d.nombre_obra, direccion: [d.direccion, d.ciudad].filter(Boolean).join(', ') })),
    };
  }

  cliente(id: string) {
    return this.clientePor({ id });
  }

  consumidorFinal() {
    return this.clientePor({ tercero: { tipo_identificacion: 'CC', numero_identificacion: NIT_CONSUMIDOR_FINAL } });
  }

  async saldosFavor(clienteId: string): Promise<SaldoFavorDisponible[]> {
    const filas = await this.db.saldoFavor.findMany({ where: { cliente_id: clienteId, saldo: { gt: 0 } }, orderBy: { creado_en: 'asc' } });
    return filas.map((f) => ({ id: f.id, saldo: f.saldo.toFixed(2), origen: f.origen, creadoEn: f.creado_en.toISOString() }));
  }

  async presentaciones(ids: readonly string[]) {
    const filas = await this.db.productoUnidad.findMany({
      where: { id: { in: [...ids] } },
      select: { id: true, unidad: { select: { codigo: true } }, producto: { select: { es_kit: true } } },
    });
    return new Map(filas.map((f) => [f.id, { pesable: UNIDADES_PESO.has(f.unidad.codigo), esKit: f.producto.es_kit }]));
  }

  async porOperacion(operacionId: string): Promise<FacturaPrevia | null> {
    const f = await this.db.factura.findUnique({
      where: { offline_uuid: operacionId },
      include: {
        pagos: { select: { cambio: true, estado_confirmacion: true } },
        cuenta_por_cobrar: { select: { valor_original: true } },
        orden_alistamientos: { select: { numero: true, bodega: { select: { nombre: true } } }, orderBy: { numero: 'asc' } },
      },
    });
    if (!f) return null;
    return {
      id: f.id,
      documento: `${f.prefijo}${f.numero}`,
      tipo: f.tipo === 'POS' ? 'POS' : 'ELECTRONICA',
      total: f.total.toFixed(2),
      cambio: dinero(f.pagos.reduce((s, p) => s.plus(dec(p.cambio.toString())), CERO)).toFixed(2),
      credito: f.cuenta_por_cobrar?.valor_original.toFixed(2) ?? '0.00',
      alistamientos: f.orden_alistamientos.map((o) => ({ numero: o.numero, bodega: o.bodega.nombre })),
      pendientesConfirmacion: f.pagos.filter((p) => p.estado_confirmacion === 'PENDIENTE').length,
    };
  }

  /** El consumidor final se crea la primera vez que se le vende (lista predeterminada, de contado). */
  private async asegurarConsumidorFinal(tx: Transaccion, usuarioId: string): Promise<string> {
    const lista = await tx.listaPrecio.findFirst({ where: { es_predeterminada: true }, select: { id: true } });
    if (!lista) return rechazar('VALIDACION', 'No hay una lista de precios predeterminada');
    await tx.$executeRaw`
      INSERT INTO "tercero" ("id", "tipo_identificacion", "numero_identificacion", "razon_social", "creado_por_id", "actualizado_en")
      VALUES (${randomUUID()}::uuid, 'CC', ${NIT_CONSUMIDOR_FINAL}, 'CONSUMIDOR FINAL', ${usuarioId}::uuid, now())
      ON CONFLICT ("tipo_identificacion", "numero_identificacion") DO NOTHING`;
    const tercero = await tx.tercero.findUniqueOrThrow({
      where: { tipo_identificacion_numero_identificacion: { tipo_identificacion: 'CC', numero_identificacion: NIT_CONSUMIDOR_FINAL } },
      select: { id: true },
    });
    await tx.$executeRaw`
      INSERT INTO "cliente" ("id", "tercero_id", "lista_precio_id", "creado_por_id", "actualizado_en")
      VALUES (${randomUUID()}::uuid, ${tercero.id}::uuid, ${lista.id}::uuid, ${usuarioId}::uuid, now())
      ON CONFLICT ("tercero_id") DO NOTHING`;
    return (await tx.cliente.findUniqueOrThrow({ where: { tercero_id: tercero.id }, select: { id: true } })).id;
  }

  async registrar(c: CobroNuevo, numerar: (fiscal: FiscalEscritura) => AsyncResult<NumeroAsignado, DomainError>): Promise<Result<CobroRegistrado, DomainError>> {
    try {
      return ok(await this.db.$transaction((tx) => this.registrarEn(tx, c, numerar), { timeout: 30_000, maxWait: 10_000 }));
    } catch (e) {
      if (e instanceof RechazoTransaccion) return err(e.error);
      const traducido = traducirErrorBaseDatos(e);
      if (traducido) return err(traducido);
      throw e;
    }
  }

  private async registrarEn(tx: Transaccion, c: CobroNuevo, numerar: (fiscal: FiscalEscritura) => AsyncResult<NumeroAsignado, DomainError>): Promise<CobroRegistrado> {
    // 1. El ticket se cobra una sola vez: se bloquea y se verifica que siga abierto y vigente
    if (c.preventaId) {
      const [p] = await tx.$queryRaw<{ estado: string; expira_en: Date }[]>`
        SELECT "estado"::text AS "estado", "expira_en" FROM "preventa" WHERE "id" = ${c.preventaId}::uuid FOR UPDATE`;
      if (!p || p.estado !== 'ABIERTA' || p.expira_en.getTime() <= c.fechaEmision.getTime()) {
        rechazar('TRANSICION_INVALIDA', 'El ticket ya no está abierto: se cobró, se anuló o venció');
      }
    }
    const clienteId = c.clienteId ?? (await this.asegurarConsumidorFinal(tx, c.cajeroId));

    // 2. Kits (RF-07): se facturan como una línea y se descargan por sus componentes
    const productos = await tx.producto.findMany({
      where: { id: { in: [...new Set(c.lineas.map((l) => l.productoId))] } },
      select: { id: true, es_kit: true, impuesto_id: true, kit_padre: { select: { componente_id: true, cantidad_base: true } } },
    });
    const producto = new Map(productos.map((p) => [p.id, p]));
    const componentes = [...new Set(productos.flatMap((p) => (p.es_kit ? p.kit_padre.map((k) => k.componente_id) : [])))];
    const bases = componentes.length
      ? await tx.productoUnidad.findMany({ where: { producto_id: { in: componentes }, factor_a_base: 1 }, select: { id: true, producto_id: true }, orderBy: { id: 'asc' } })
      : [];
    const presentacionBase = new Map<string, string>();
    for (const b of bases) if (!presentacionBase.has(b.producto_id)) presentacionBase.set(b.producto_id, b.id);

    const lineaIds = c.lineas.map(() => randomUUID());
    const inventario: LineaInventario[] = [];
    c.lineas.forEach((l, i) => {
      const p = producto.get(l.productoId);
      if (!p) return rechazar('NO_ENCONTRADO', `El producto ${l.sku} no existe`);
      if (!p.es_kit) {
        inventario.push({ id: lineaIds[i] as string, productoId: l.productoId, productoUnidadId: l.productoUnidadId, bodegaId: l.bodegaId, cantidadBase: l.cantidadBase, entregarAhoraBase: l.entregarAhoraBase, padreId: null });
        return;
      }
      if (p.kit_padre.length === 0) return rechazar('VALIDACION', `El kit ${l.sku} no tiene componentes`);
      const proporcion = dec(l.entregarAhoraBase).div(dec(l.cantidadBase));
      for (const k of p.kit_padre) {
        const base = presentacionBase.get(k.componente_id);
        if (!base) return rechazar('VALIDACION', `Un componente del kit ${l.sku} no tiene presentación en unidad base`);
        const q = cantidad(dec(l.cantidadBase).times(dec(k.cantidad_base.toString())));
        inventario.push({
          id: randomUUID(),
          productoId: k.componente_id,
          productoUnidadId: base,
          bodegaId: l.bodegaId,
          cantidadBase: q.toString(),
          entregarAhoraBase: cantidad(q.times(proporcion)).toString(),
          padreId: lineaIds[i] as string,
        });
      }
    });

    // 3. Número sin saltos, en esta misma transacción
    const numero = await numerar(new PrismaFiscalEscritura(tx));
    if (!numero.ok) throw new RechazoTransaccion(numero.error);
    const documento = numero.value.documento;

    // 4. Kardex: lo vendido pasa de disponible a custodia, con bloqueo de filas (CB-04)
    const movimientos: MovimientoPlaneado[] = inventario.map((l) => ({
      productoId: l.productoId,
      bodegaId: l.bodegaId,
      tipo: 'SALIDA_VENTA',
      naturaleza: 'SALIDA',
      cantidad: l.cantidadBase,
      aCustodia: true,
    }));
    const resultados = await registrarMovimientos(
      tx,
      { tipo: c.tipo === 'POS' ? 'TIRILLA_POS' : 'FACTURA_ELECTRONICA', id: c.facturaId, numero: documento, usuarioId: c.cajeroId, terminalId: c.caja.terminalId, fechaContable: c.fechaContable },
      movimientos,
    );
    const costo = new Map(inventario.map((l, i) => [l.id, { unitario: resultados[i]?.costoUnitario ?? '0', total: resultados[i]?.costoTotal ?? '0' }]));
    const costoTotal = dinero(resultados.reduce((s, r) => s.plus(dec(r.costoTotal)), CERO));
    const costoLinea = (l: LineaCobro, i: number): string => {
      const id = lineaIds[i] as string;
      const propio = costo.get(id);
      if (propio) return propio.unitario;
      const total = inventario.filter((x) => x.padreId === id).reduce((s, x) => s.plus(dec(costo.get(x.id)?.total ?? '0')), CERO);
      return costoUnitario(total.div(dec(l.cantidadBase))).toString();
    };

    // 5. Factura y líneas (inalterables una vez emitidas)
    await tx.factura.create({
      data: {
        id: c.facturaId,
        tipo: c.tipo,
        prefijo: numero.value.prefijo,
        numero: BigInt(numero.value.numero),
        consecutivo_id: numero.value.consecutivoId,
        cliente_id: clienteId,
        direccion_id: c.direccionId,
        vendedor_id: c.vendedorId,
        cajero_id: c.cajeroId,
        terminal_id: c.caja.terminalId,
        turno_caja_id: c.caja.turnoId,
        sucursal_id: c.caja.sucursalId,
        preventa_id: c.preventaId,
        cotizacion_id: c.cotizacionId,
        modalidad_entrega: c.modalidad,
        es_credito: dec(c.credito).gt(0),
        fecha_emision: c.fechaEmision,
        fecha_contable: new Date(`${c.fechaContable}T00:00:00Z`),
        fecha_vencimiento: c.fechaVencimiento ? new Date(`${c.fechaVencimiento}T00:00:00Z`) : null,
        subtotal: c.subtotal,
        descuento: c.descuento,
        impuestos: c.impuestos,
        total: c.total,
        costo_total: costoTotal.toFixed(2),
        estado_fiscal: 'PENDIENTE',
        offline_uuid: c.operacionId,
        observaciones: c.observaciones,
        aprobacion_descuento_id: c.aprobacionDescuentoId,
        aprobacion_credito_id: c.aprobacionCreditoId,
      },
    });
    let n = 0;
    const filas: Prisma.FacturaLineaCreateManyInput[] = [];
    c.lineas.forEach((l, i) => {
      const id = lineaIds[i] as string;
      filas.push({
        id,
        factura_id: c.facturaId,
        linea: ++n,
        producto_id: l.productoId,
        producto_unidad_id: l.productoUnidadId,
        bodega_id: l.bodegaId,
        cantidad: l.cantidad,
        cantidad_base: l.cantidadBase,
        precio_lista: l.precioLista,
        precio_unitario: l.precioUnitario,
        descuento_pct: l.descuentoManualPct,
        descuento_volumen_pct: l.descuentoVolumenPct,
        impuesto_id: producto.get(l.productoId)?.impuesto_id ?? null,
        tarifa_impuesto_pct: l.ivaPct,
        valor_impuesto: l.iva,
        subtotal: l.subtotal,
        total: l.total,
        costo_unitario: costoLinea(l, i),
      });
      for (const k of inventario.filter((x) => x.padreId === id)) {
        filas.push({
          id: k.id,
          factura_id: c.facturaId,
          linea: ++n,
          producto_id: k.productoId,
          producto_unidad_id: k.productoUnidadId,
          bodega_id: k.bodegaId,
          kit_linea_padre_id: id,
          cantidad: k.cantidadBase,
          cantidad_base: k.cantidadBase,
          precio_lista: 0,
          precio_unitario: 0,
          subtotal: 0,
          total: 0,
          costo_unitario: costo.get(k.id)?.unitario ?? '0',
        });
      }
    });
    await tx.facturaLinea.createMany({ data: filas });

    // 6. Custodia (RF-15): lo facturado queda a nombre del cliente hasta su salida física
    const custodias = inventario.map((l) => ({ id: randomUUID(), l }));
    await tx.custodiaSaldo.createMany({
      data: custodias.map(({ id, l }) => ({
        id,
        factura_linea_id: l.id,
        cliente_id: clienteId,
        producto_id: l.productoId,
        bodega_id: l.bodegaId,
        cantidad_facturada: l.cantidadBase,
        costo_unitario: costo.get(l.id)?.unitario ?? '0',
      })),
    });
    await tx.movimientoCustodia.createMany({
      data: custodias.map(({ id, l }) => ({ custodia_saldo_id: id, tipo: 'INGRESO_FACTURA', cantidad: l.cantidadBase, usuario_id: c.cajeroId })),
    });

    // 7. Pagos: referencias bancarias únicas, saldo a favor que se consume y crédito a cartera
    const fecha = new Date(`${c.fechaContable}T00:00:00Z`);
    for (const p of c.pagos) {
      if (p.medio === 'TRANSFERENCIA' || p.medio === 'CHEQUE') {
        const n = await tx.$executeRaw`
          INSERT INTO "referencia_transferencia" ("banco_origen", "referencia") VALUES (${p.banco}, ${p.referencia}) ON CONFLICT DO NOTHING`;
        if (n === 0) rechazar('DUPLICADO', `La referencia ${p.referencia} de ${p.banco} ya se registró en otro pago`, { campo: 'pagos', referencia: p.referencia });
      }
      if (p.medio === 'SALDO_FAVOR') {
        const n = await tx.$executeRaw`
          UPDATE "saldo_favor" SET "saldo" = "saldo" - ${p.valor}::numeric
          WHERE "id" = ${p.saldoFavorId}::uuid AND "cliente_id" = ${clienteId}::uuid AND "saldo" >= ${p.valor}::numeric`;
        if (n === 0) rechazar('VALIDACION', 'El saldo a favor no alcanza o ya se usó', { campo: 'pagos' });
      }
      await tx.pago.create({
        data: {
          turno_caja_id: c.caja.turnoId,
          factura_id: c.facturaId,
          medio: p.medio,
          valor: p.valor,
          ...(p.medio === 'EFECTIVO' ? { valor_recibido: p.recibido, cambio: dinero(dec(p.recibido).minus(dec(p.valor))).toFixed(2) } : {}),
          ...(p.medio === 'TARJETA_DEBITO' || p.medio === 'TARJETA_CREDITO' ? { numero_aprobacion: p.numeroAprobacion } : {}),
          ...(p.medio === 'TRANSFERENCIA' || p.medio === 'CHEQUE' ? { banco_origen: p.banco, referencia: p.referencia } : {}),
          ...(p.medio === 'SALDO_FAVOR' ? { saldo_favor_id: p.saldoFavorId } : {}),
          estado_confirmacion: estadoConfirmacion(p.medio),
          fecha_contable: fecha,
        },
      });
    }
    if (dec(c.credito).gt(0) && c.fechaVencimiento) {
      await tx.cuentaPorCobrar.create({
        data: { factura_id: c.facturaId, cliente_id: clienteId, valor_original: c.credito, saldo: c.credito, fecha_vencimiento: new Date(`${c.fechaVencimiento}T00:00:00Z`) },
      });
    }

    // 8. Una orden de alistamiento por bodega con lo que se entrega ahora
    const porBodega = new Map<string, LineaInventario[]>();
    for (const l of inventario) if (dec(l.entregarAhoraBase).gt(0)) porBodega.set(l.bodegaId, [...(porBodega.get(l.bodegaId) ?? []), l]);
    const alistamientos: { numero: string; bodega: string }[] = [];
    for (const [bodegaId, lineas] of [...porBodega.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
      const [{ n }] = await tx.$queryRaw<[{ n: bigint }]>`SELECT nextval('orden_alistamiento_seq') AS n`;
      const orden = await tx.ordenAlistamiento.create({
        data: {
          numero: numeroAlistamiento(n),
          factura_id: c.facturaId,
          bodega_id: bodegaId,
          orden_alistamiento_lineas: { create: lineas.map((l) => ({ factura_linea_id: l.id, producto_id: l.productoId, cantidad_base: l.entregarAhoraBase })) },
        },
        select: { numero: true, bodega: { select: { nombre: true } } },
      });
      alistamientos.push({ numero: orden.numero, bodega: orden.bodega.nombre });
    }

    // 9. El ticket queda cobrado y la factura en cola para transmitirse al ente tributario
    if (c.preventaId) {
      await tx.$executeRaw`UPDATE "preventa" SET "estado" = 'COBRADA', "cobrada_en" = ${c.fechaEmision} WHERE "id" = ${c.preventaId}::uuid AND "estado" = 'ABIERTA'`;
    }
    await tx.outboxEvento.create({
      data: { agregado: 'factura', agregado_id: c.facturaId, tipo_evento: 'FacturaEmitida', payload: { documento, tipo: c.tipo, total: c.total, clienteId } },
    });
    return { id: c.facturaId, documento, alistamientos };
  }

  async detalle(id: string) {
    const f = await this.db.factura.findUnique({
      where: { id },
      include: {
        cliente: { include: { tercero: { select: { razon_social: true, numero_identificacion: true, dv: true } } } },
        direccion: { select: { nombre_obra: true, direccion: true, ciudad: true } },
        cajero: { select: { nombre_completo: true } },
        vendedor: { select: { nombre_completo: true } },
        terminal: { select: { codigo: true } },
        sucursal: { select: { nombre: true } },
        preventa: { select: { codigo_ticket: true } },
        consecutivo: { include: { resolucion: true } },
        factura_lineas: {
          include: { producto: { select: { sku: true, nombre: true } }, producto_unidad: { include: { unidad: { select: { codigo: true } } } } },
          orderBy: { linea: 'asc' },
        },
        pagos: { orderBy: { creado_en: 'asc' } },
        cuenta_por_cobrar: { select: { valor_original: true, fecha_vencimiento: true } },
        orden_alistamientos: { include: { bodega: { select: { nombre: true } } }, orderBy: { numero: 'asc' } },
      },
    });
    if (!f) return null;
    const t = f.cliente.tercero;
    const r = f.consecutivo.resolucion;
    const fecha = (d: Date) => d.toISOString().slice(0, 10);
    const lineas = f.factura_lineas;
    const propias = lineas.filter((l) => !l.kit_linea_padre_id);
    const detalle: FacturaDetalle & { sucursalId: string; cajeroId: string; vendedorId: string | null } = {
      id: f.id,
      documento: `${f.prefijo}${f.numero}`,
      tipo: f.tipo,
      estado: f.estado,
      estadoFiscal: f.estado_fiscal,
      fechaEmision: f.fecha_emision.toISOString(),
      cliente: { id: f.cliente.id, razonSocial: t.razon_social, identificacion: identificacion(t.numero_identificacion, t.dv), consumidorFinal: t.numero_identificacion === NIT_CONSUMIDOR_FINAL },
      direccion: f.direccion ? `${f.direccion.nombre_obra} · ${[f.direccion.direccion, f.direccion.ciudad].filter(Boolean).join(', ')}` : null,
      cajero: f.cajero.nombre_completo,
      vendedor: f.vendedor?.nombre_completo ?? null,
      terminal: f.terminal.codigo,
      sucursal: f.sucursal.nombre,
      modalidad: f.modalidad_entrega,
      preventa: f.preventa?.codigo_ticket ?? null,
      observaciones: f.observaciones,
      lineas: lineas.map((l) => ({
        linea: l.linea,
        sku: l.producto.sku,
        nombre: l.producto.nombre,
        unidad: l.producto_unidad.unidad.codigo,
        cantidad: l.cantidad.toString(),
        precioUnitarioConIva: conIva(l.precio_unitario.toString(), l.tarifa_impuesto_pct.toString()),
        descuentoPct: dec(l.descuento_pct.toString()).plus(dec(l.descuento_volumen_pct.toString())).toFixed(2),
        ivaPct: l.tarifa_impuesto_pct.toString(),
        total: l.total.toFixed(2),
        esComponente: l.kit_linea_padre_id !== null,
      })),
      subtotal: f.subtotal.toFixed(2),
      impuestos: f.impuestos.toFixed(2),
      total: f.total.toFixed(2),
      ivaPorTarifa: ivaPorTarifa(propias.map((l) => ({ ivaPct: l.tarifa_impuesto_pct.toString(), subtotal: l.subtotal.toString(), iva: l.valor_impuesto.toString() }))),
      pagos: f.pagos.map((p) => ({
        medio: p.medio,
        valor: p.valor.toFixed(2),
        recibido: p.valor_recibido?.toFixed(2) ?? null,
        cambio: p.cambio.toFixed(2),
        banco: p.banco_origen,
        referencia: p.referencia,
        numeroAprobacion: p.numero_aprobacion,
        estadoConfirmacion: p.estado_confirmacion,
      })),
      cambio: dinero(f.pagos.reduce((s, p) => s.plus(dec(p.cambio.toString())), CERO)).toFixed(2),
      credito: f.cuenta_por_cobrar ? { valor: f.cuenta_por_cobrar.valor_original.toFixed(2), vence: fecha(f.cuenta_por_cobrar.fecha_vencimiento) } : null,
      alistamientos: f.orden_alistamientos.map((o) => ({ numero: o.numero, bodega: o.bodega.nombre, estado: o.estado })),
      resolucion: r ? { numero: r.numero_resolucion, desde: r.numero_desde.toString(), hasta: r.numero_hasta.toString(), vigenteDesde: fecha(r.vigente_desde), vigenteHasta: fecha(r.vigente_hasta) } : null,
      sucursalId: f.sucursal_id,
      cajeroId: f.cajero_id,
      vendedorId: f.vendedor_id,
    };
    return detalle;
  }

  async ventasTurno(turnoId: string): Promise<VentasTurno> {
    const facturas = await this.db.factura.findMany({
      where: { turno_caja_id: turnoId, estado: 'EMITIDA' },
      include: { cliente: { include: { tercero: { select: { razon_social: true } } } }, pagos: { select: { medio: true, valor: true } } },
      orderBy: { fecha_emision: 'desc' },
    });
    const porMedio = new Map<MedioPago, ReturnType<typeof dec>>();
    for (const f of facturas) for (const p of f.pagos) porMedio.set(p.medio, (porMedio.get(p.medio) ?? CERO).plus(dec(p.valor.toString())));
    return {
      turnoId,
      facturas: facturas.map((f) => ({
        id: f.id,
        documento: `${f.prefijo}${f.numero}`,
        cliente: f.cliente.tercero.razon_social,
        total: f.total.toFixed(2),
        fechaEmision: f.fecha_emision.toISOString(),
        medios: [...new Set(f.pagos.map((p) => p.medio))],
      })),
      porMedio: [...porMedio.entries()].map(([medio, valor]) => ({ medio, valor: dinero(valor).toFixed(2) })),
      total: dinero(facturas.reduce((s, f) => s.plus(dec(f.total.toString())), CERO)).toFixed(2),
    };
  }

  async eventoCarrito(e: EventoCarritoEntrada & { terminalId: string; usuarioId: string; turnoId: string | null }): Promise<Result<true, DomainError>> {
    try {
      await this.db.eventoCarrito.create({
        data: { terminal_id: e.terminalId, usuario_id: e.usuarioId, turno_id: e.turnoId, carrito_ref: e.carritoRef, producto_id: e.productoId, cantidad: e.cantidad, valor: e.valor },
      });
      return ok(true);
    } catch (x) {
      const traducido = traducirErrorBaseDatos(x);
      if (traducido) return err(traducido);
      throw x;
    }
  }

  async confirmaciones(estado: 'PENDIENTE' | 'TODAS', sucursales: readonly string[] | null): Promise<PagoPorConfirmar[]> {
    const filas = await this.db.pago.findMany({
      where: {
        medio: { in: ['TRANSFERENCIA', 'CHEQUE'] },
        ...(estado === 'PENDIENTE' ? { estado_confirmacion: 'PENDIENTE' as const } : {}),
        factura: sucursales ? { sucursal_id: { in: [...sucursales] } } : { isNot: null },
      },
      include: {
        factura: { select: { id: true, prefijo: true, numero: true, cliente: { select: { tercero: { select: { razon_social: true } } } } } },
        turno_caja: { select: { cajero: { select: { nombre_completo: true } }, terminal: { select: { codigo: true } } } },
        confirmado_por: { select: { nombre_completo: true } },
      },
      orderBy: { creado_en: estado === 'PENDIENTE' ? 'asc' : 'desc' },
      take: 200,
    });
    return filas.flatMap((p) =>
      p.factura && (p.medio === 'TRANSFERENCIA' || p.medio === 'CHEQUE')
        ? [
            {
              id: p.id,
              medio: p.medio,
              banco: p.banco_origen ?? '',
              referencia: p.referencia ?? '',
              valor: p.valor.toFixed(2),
              factura: { id: p.factura.id, documento: `${p.factura.prefijo}${p.factura.numero}` },
              cliente: p.factura.cliente.tercero.razon_social,
              cajero: p.turno_caja?.cajero.nombre_completo ?? '',
              terminal: p.turno_caja?.terminal.codigo ?? '',
              recibidoEn: p.creado_en.toISOString(),
              estado: p.estado_confirmacion,
              confirmadoPor: p.confirmado_por?.nombre_completo ?? null,
              confirmadoEn: p.confirmado_en?.toISOString() ?? null,
              motivoRechazo: p.motivo_rechazo,
            },
          ]
        : [],
    );
  }

  async pagoParaConfirmar(id: string) {
    const p = await this.db.pago.findUnique({
      where: { id },
      include: { factura: { select: { sucursal_id: true, prefijo: true, numero: true } }, turno_caja: { select: { cajero_id: true } } },
    });
    if (!p?.factura || (p.medio !== 'TRANSFERENCIA' && p.medio !== 'CHEQUE')) return null;
    return {
      id: p.id,
      sucursalId: p.factura.sucursal_id,
      cajeroId: p.turno_caja?.cajero_id ?? '',
      estado: p.estado_confirmacion,
      banco: p.banco_origen ?? '',
      referencia: p.referencia ?? '',
      documento: `${p.factura.prefijo}${p.factura.numero}`,
      valor: p.valor.toFixed(2),
    };
  }

  async decidir(id: string, usuarioId: string, d: DecisionConfirmacionValidada, ahora: Date): Promise<Result<true, DomainError>> {
    try {
      const n = await this.db.$executeRaw`
        UPDATE "pago" SET "estado_confirmacion" = ${d.decision === 'CONFIRMAR' ? 'CONFIRMADO' : 'RECHAZADO'}::"EstadoConfirmacionPago",
          "confirmado_por_id" = ${usuarioId}::uuid, "confirmado_en" = ${ahora}, "motivo_rechazo" = ${d.decision === 'RECHAZAR' ? d.motivo : null}
        WHERE "id" = ${id}::uuid AND "estado_confirmacion" = 'PENDIENTE'`;
      return n === 1 ? ok(true) : err(domainError('TRANSICION_INVALIDA', 'Este pago ya fue confirmado o rechazado'));
    } catch (e) {
      const traducido = traducirErrorBaseDatos(e);
      if (traducido) return err(traducido);
      throw e;
    }
  }
}