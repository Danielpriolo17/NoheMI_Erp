import { Injectable } from '@nestjs/common';
import { Prisma } from '@nohemi/db';
import type { CostoActualizado, EstadoRecepcion, ItemActa } from '@nohemi/contracts';
import { type DomainError, type Result, dec, domainError, err, formatoNit, ok } from '@nohemi/domain-core';
import { traducirErrorBaseDatos } from '../../../comun/errores/errores-base-datos';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import { RechazoTransaccion, type Transaccion, registrarMovimientos } from '../../inventario/infraestructura/motor-kardex';
import type {
  AplicacionRecepcion, CabeceraRecepcionPersistible, ContextoRecepcion, FilaRecepcionDetalle, FilaRecepcionResumen, RecepcionParaAprobar,
  RecepcionesRepositorio,
} from '../aplicacion/puertos';
import { costoBaseOc, estadoOcTrasRecepcion, revisarMargen } from '../dominio/recepcion';

const ABIERTAS = ['EN_CONTEO', 'PENDIENTE_APROBACION'] as const;
const fechaIso = (d: Date) => d.toISOString().slice(0, 10);
const comoFecha = (iso: string) => new Date(`${iso}T00:00:00Z`);

const incluirResumen = {
  orden_compra: { select: { id: true, numero: true, proveedor: { select: { id: true, tercero: { select: { razon_social: true, numero_identificacion: true, dv: true } } } } } },
  bodega: { select: { id: true, codigo: true, nombre: true, sucursal_id: true, sucursal: { select: { nombre: true } } } },
  recibido_por: { select: { nombre_completo: true } },
  aprobada_por: { select: { nombre_completo: true } },
  factura_proveedors: { select: { total: true }, take: 1 },
  _count: { select: { acta_discrepancias: true } },
} satisfies Prisma.RecepcionInclude;
type FilaResumen = Prisma.RecepcionGetPayload<{ include: typeof incluirResumen }>;

function resumen(r: FilaResumen): FilaRecepcionResumen {
  const t = r.orden_compra.proveedor.tercero;
  return {
    id: r.id,
    numero: r.numero,
    estado: r.estado,
    ordenCompra: { id: r.orden_compra.id, numero: r.orden_compra.numero },
    proveedor: { id: r.orden_compra.proveedor.id, razonSocial: t.razon_social, identificacion: formatoNit(t.numero_identificacion, t.dv) },
    bodega: { id: r.bodega.id, codigo: r.bodega.codigo, nombre: r.bodega.nombre, sucursal: r.bodega.sucursal.nombre },
    facturaNumero: r.factura_proveedor_numero,
    fechaContable: fechaIso(r.fecha_contable),
    creadoEn: r.creado_en.toISOString(),
    recibidoPor: r.recibido_por.nombre_completo,
    aprobadaPor: r.aprobada_por?.nombre_completo ?? null,
    discrepancias: r._count.acta_discrepancias,
    total: r.factura_proveedors[0]?.total.toString() ?? null,
    sucursalId: r.bodega.sucursal_id,
  };
}

/** Rechazos controlados y errores de la base como errores de dominio. */
function traducir(e: unknown): Result<never, DomainError> {
  if (e instanceof RechazoTransaccion) return err(e.error);
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002' && String(e.meta?.target ?? e.message).includes('recepcion_abierta_por_oc_key')) {
    return err(domainError('TRANSICION_INVALIDA', 'La OC ya tiene otra recepción pendiente de aprobación'));
  }
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002' && String(e.meta?.target ?? e.message).includes('proveedor_id')) {
    return err(domainError('DUPLICADO', 'La factura de este proveedor ya fue causada en Cuentas por Pagar'));
  }
  const t = traducirErrorBaseDatos(e);
  if (t) return err(t);
  throw e;
}

@Injectable()
export class PrismaRecepcionesRepositorio implements RecepcionesRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  async contexto(ordenCompraId: string, productoIds: readonly string[], series: readonly { productoId: string; numero: string }[], facturaNumero: string): Promise<ContextoRecepcion> {
    const c = this.prisma.cliente;
    const oc = await c.ordenCompra.findUnique({
      where: { id: ordenCompraId },
      select: {
        id: true,
        numero: true,
        estado: true,
        proveedor_id: true,
        bodega_id: true,
        sucursal_id: true,
        creada_por_id: true,
        aprobada_por_id: true,
        proveedor: { select: { plazo_dias: true, pronto_pago_pct: true, pronto_pago_dias: true } },
        recepcions: { where: { estado: { in: [...ABIERTAS] } }, select: { numero: true }, take: 1 },
        orden_compra_lineas: {
          select: {
            id: true,
            producto_id: true,
            cantidad_base: true,
            cantidad_recibida_base: true,
            costo_unitario: true,
            descuento_pct: true,
            producto_unidad: { select: { factor_a_base: true } },
            impuesto: { select: { tarifa_pct: true } },
          },
        },
      },
    });
    const ids = [...new Set([...productoIds, ...(oc?.orden_compra_lineas.map((l) => l.producto_id) ?? [])])];
    const [productos, existentes, facturas, abiertas] = await Promise.all([
      c.producto.findMany({
        where: { id: { in: ids } },
        select: {
          id: true,
          sku: true,
          estado: true,
          es_kit: true,
          controla_serie: true,
          unidad_base: { select: { decimales: true } },
          impuesto: { select: { tarifa_pct: true, estado: true } },
        },
      }),
      series.length
        ? c.serie.findMany({ where: { OR: series.map((x) => ({ producto_id: x.productoId, numero: x.numero })) }, select: { producto_id: true, numero: true } })
        : Promise.resolve([]),
      oc && facturaNumero ? c.facturaProveedor.count({ where: { proveedor_id: oc.proveedor_id, numero: facturaNumero } }) : Promise.resolve(0),
      oc && facturaNumero
        ? c.recepcion.count({ where: { factura_proveedor_numero: facturaNumero, estado: { in: [...ABIERTAS] }, orden_compra: { proveedor_id: oc.proveedor_id } } })
        : Promise.resolve(0),
    ]);
    return {
      oc: oc
        ? {
            id: oc.id,
            numero: oc.numero,
            estado: oc.estado,
            proveedorId: oc.proveedor_id,
            bodegaId: oc.bodega_id,
            sucursalId: oc.sucursal_id,
            creadaPorId: oc.creada_por_id,
            aprobadaPorId: oc.aprobada_por_id,
            recepcionAbierta: oc.recepcions[0]?.numero ?? null,
            lineas: oc.orden_compra_lineas.map((l) => ({
              lineaOcId: l.id,
              productoId: l.producto_id,
              cantidadBase: l.cantidad_base.toString(),
              recibidaBase: l.cantidad_recibida_base.toString(),
              costoUnitario: l.costo_unitario.toString(),
              descuentoPct: l.descuento_pct.toString(),
              factor: l.producto_unidad.factor_a_base.toString(),
              tarifaPct: l.impuesto?.tarifa_pct.toString() ?? null,
            })),
          }
        : null,
      productos: new Map(
        productos.map((p) => [
          p.id,
          {
            sku: p.sku,
            decimales: p.unidad_base.decimales,
            controlaSerie: p.controla_serie,
            esKit: p.es_kit,
            activo: p.estado === 'ACTIVO',
            tarifaPct: p.impuesto?.estado === 'ACTIVO' ? p.impuesto.tarifa_pct.toString() : null,
          },
        ]),
      ),
      seriesExistentes: new Set(existentes.map((x) => `${x.producto_id}|${x.numero}`)),
      facturaUsada: facturas + abiertas > 0,
      proveedor: oc ? { plazoDias: oc.proveedor.plazo_dias, prontoPagoPct: oc.proveedor.pronto_pago_pct.toString(), prontoPagoDias: oc.proveedor.pronto_pago_dias } : null,
    };
  }

  async registrar(d: CabeceraRecepcionPersistible, aplicacion: AplicacionRecepcion | null): Promise<Result<{ id: string; numero: string }, DomainError>> {
    try {
      const r = await this.prisma.cliente.$transaction(
        async (tx) => {
          // Serializa con otras recepciones y con la anulación de la misma OC
          const [oc] = await tx.$queryRaw<{ estado: string }[]>`SELECT "estado" FROM "orden_compra" WHERE "id" = ${d.ordenCompraId}::uuid FOR UPDATE`;
          if (oc?.estado !== 'APROBADA' && oc?.estado !== 'RECIBIDA_PARCIAL') {
            throw new RechazoTransaccion(domainError('TRANSICION_INVALIDA', 'La orden de compra ya no tiene mercancía por recibir'));
          }
          const [{ n }] = await tx.$queryRaw<[{ n: bigint }]>`SELECT nextval('recepcion_numero_seq') AS n`;
          const numero = `RC-${String(n).padStart(6, '0')}`;
          const rec = await tx.recepcion.create({
            data: {
              numero,
              orden_compra_id: d.ordenCompraId,
              bodega_id: d.bodegaId,
              remision_proveedor: d.remisionProveedor,
              factura_proveedor_numero: d.facturaNumero,
              valor_flete: d.valorFlete,
              valor_seguro: d.valorSeguro,
              recibido_por_id: d.recibidoPorId,
              fecha_contable: comoFecha(d.fechaContable),
            },
            select: { id: true },
          });
          await tx.recepcionLinea.createMany({
            data: d.lineas.map((l) => ({
              recepcion_id: rec.id,
              orden_compra_linea_id: l.lineaOcId,
              producto_id: l.productoId,
              cantidad_contada_base: l.contadaBase,
              cantidad_averiada_base: l.averiadaBase,
              series_escaneadas: [...l.series],
              observacion: l.observacion,
            })),
          });
          const lineas = await tx.recepcionLinea.findMany({ where: { recepcion_id: rec.id }, select: { id: true, producto_id: true, observacion: true } });
          const porProducto = new Map(lineas.map((l) => [l.producto_id, l]));
          if (d.discrepancias.length) {
            await tx.actaDiscrepancia.createMany({
              data: d.discrepancias.map((x) => ({
                recepcion_id: rec.id,
                recepcion_linea_id: porProducto.get(x.productoId)?.id ?? null,
                producto_id: x.productoId,
                tipo: x.tipo,
                cantidad_base: x.cantidadBase,
                // La nota del bodeguero describe el daño: solo acompaña a la avería
                observacion: x.tipo === 'AVERIA' ? (porProducto.get(x.productoId)?.observacion ?? null) : null,
              })),
            });
          }
          if (aplicacion) {
            await this.aplicarEnTx(tx, { id: rec.id, numero, ordenCompraId: d.ordenCompraId, bodegaId: d.bodegaId }, aplicacion);
          } else {
            await tx.recepcion.update({ where: { id: rec.id }, data: { estado: 'PENDIENTE_APROBACION' } });
          }
          return { id: rec.id, numero };
        },
        { timeout: 30_000, maxWait: 10_000 },
      );
      return ok(r);
    } catch (e) {
      return traducir(e);
    }
  }

  async paraAprobar(id: string): Promise<RecepcionParaAprobar | null> {
    const r = await this.prisma.cliente.recepcion.findUnique({
      where: { id },
      include: {
        bodega: { select: { sucursal_id: true } },
        orden_compra: { select: { proveedor_id: true } },
        recepcion_lineas: true,
        acta_discrepancias: { select: { tipo: true, producto_id: true, cantidad_base: true } },
      },
    });
    if (!r) return null;
    return {
      id: r.id,
      numero: r.numero,
      estado: r.estado,
      sucursalId: r.bodega.sucursal_id,
      recibidoPorId: r.recibido_por_id,
      ordenCompraId: r.orden_compra_id,
      proveedorId: r.orden_compra.proveedor_id,
      facturaNumero: r.factura_proveedor_numero ?? r.numero,
      fechaContable: fechaIso(r.fecha_contable),
      valorFlete: r.valor_flete.toString(),
      valorSeguro: r.valor_seguro.toString(),
      lineas: r.recepcion_lineas.map((l) => ({
        id: l.id,
        productoId: l.producto_id,
        lineaOcId: l.orden_compra_linea_id,
        contadaBase: l.cantidad_contada_base.toString(),
        averiadaBase: l.cantidad_averiada_base.toString(),
        series: l.series_escaneadas,
        observacion: l.observacion,
      })),
      actas: r.acta_discrepancias.map((a) => ({ tipo: a.tipo, productoId: a.producto_id, cantidadBase: a.cantidad_base.toString() })),
    };
  }

  async aplicar(id: string, a: AplicacionRecepcion): Promise<Result<void, DomainError>> {
    try {
      await this.prisma.cliente.$transaction(
        async (tx) => {
          const [r] = await tx.$queryRaw<{ estado: string; numero: string; orden_compra_id: string; bodega_id: string }[]>`
            SELECT "estado", "numero", "orden_compra_id", "bodega_id" FROM "recepcion" WHERE "id" = ${id}::uuid FOR UPDATE`;
          if (r?.estado !== 'PENDIENTE_APROBACION') throw new RechazoTransaccion(domainError('TRANSICION_INVALIDA', 'La recepción ya fue decidida por otro usuario'));
          await tx.$queryRaw`SELECT 1 FROM "orden_compra" WHERE "id" = ${r.orden_compra_id}::uuid FOR UPDATE`;
          await this.aplicarEnTx(tx, { id, numero: r.numero, ordenCompraId: r.orden_compra_id, bodegaId: r.bodega_id }, a);
        },
        { timeout: 30_000, maxWait: 10_000 },
      );
      return ok(undefined);
    } catch (e) {
      return traducir(e);
    }
  }

  /**
   * Aplica la recepción: entrada valorizada al Kardex (CPP y último costo), series en stock,
   * avance y estado de la OC, último costo del proveedor, decisión del acta y causación en CxP.
   */
  private async aplicarEnTx(tx: Transaccion, rec: { id: string; numero: string; ordenCompraId: string; bodegaId: string }, a: AplicacionRecepcion): Promise<void> {
    const documento = { tipo: 'RECEPCION' as const, id: rec.id, numero: rec.numero, usuarioId: a.usuarioId, terminalId: a.terminalId, fechaContable: a.fechaContable };
    const lineas = new Map((await tx.recepcionLinea.findMany({ where: { recepcion_id: rec.id }, select: { id: true, producto_id: true } })).map((l) => [l.producto_id, l.id]));

    await registrarMovimientos(
      tx,
      documento,
      a.entradas.map((e) => ({ productoId: e.productoId, bodegaId: rec.bodegaId, tipo: 'ENTRADA_COMPRA', naturaleza: 'ENTRADA', cantidad: e.aceptadaBase, costoUnitario: e.costoEntrada })),
    );
    for (const e of a.entradas) {
      const lineaId = lineas.get(e.productoId);
      if (lineaId) await tx.recepcionLinea.update({ where: { id: lineaId }, data: { costo_unitario_base: e.costoEntrada } });
      for (const numero of e.series) {
        const serie = await tx.serie.create({
          data: { producto_id: e.productoId, numero, estado: 'EN_STOCK', bodega_id: rec.bodegaId, recepcion_linea_id: lineaId ?? null },
          select: { id: true },
        });
        await tx.serieMovimiento.create({
          data: {
            serie_id: serie.id,
            estado_anterior: null,
            estado_nuevo: 'EN_STOCK',
            bodega_id: rec.bodegaId,
            documento_tipo: 'RECEPCION',
            documento_id: rec.id,
            documento_numero: rec.numero,
            usuario_id: a.usuarioId,
          },
        });
      }
      if (e.lineaOcId) {
        await tx.ordenCompraLinea.update({ where: { id: e.lineaOcId }, data: { cantidad_recibida_base: { increment: e.aceptadaBase } } });
      }
    }

    // Estado de la OC según lo recibido acumulado
    const oc = await tx.ordenCompra.findUniqueOrThrow({
      where: { id: rec.ordenCompraId },
      select: { estado: true, proveedor_id: true, observaciones: true, orden_compra_lineas: { select: { cantidad_base: true, cantidad_recibida_base: true } } },
    });
    const lineasOc = oc.orden_compra_lineas.map((l) => ({ cantidadBase: l.cantidad_base.toString(), recibidaBase: l.cantidad_recibida_base.toString() }));
    let nuevo: string = estadoOcTrasRecepcion(lineasOc, a.cerrarSaldo);
    if (nuevo === 'RECIBIDA_PARCIAL' && !lineasOc.some((l) => dec(l.recibidaBase).gt(0))) nuevo = oc.estado;
    if (nuevo !== oc.estado) {
      await tx.ordenCompra.update({
        where: { id: rec.ordenCompraId },
        data: {
          estado: nuevo as 'RECIBIDA' | 'RECIBIDA_PARCIAL' | 'CERRADA',
          ...(nuevo === 'CERRADA' ? { observaciones: [oc.observaciones, `Saldo cerrado al aprobar la recepción ${rec.numero}`].filter(Boolean).join('\n') } : {}),
        },
      });
    }

    // El proveedor queda con su último costo neto (sin gastos) por producto
    for (const e of a.entradas) {
      await tx.proveedorProducto.upsert({
        where: { proveedor_id_producto_id: { proveedor_id: oc.proveedor_id, producto_id: e.productoId } },
        create: { proveedor_id: oc.proveedor_id, producto_id: e.productoId, ultimo_costo: e.costoBase },
        update: { ultimo_costo: e.costoBase },
      });
    }

    if (a.aprobadorId) {
      const actas = await tx.actaDiscrepancia.findMany({ where: { recepcion_id: rec.id, estado: 'PENDIENTE' }, select: { id: true, tipo: true, producto_id: true } });
      for (const acta of actas) {
        const rechazada = acta.tipo === 'SOBRANTE' && !a.sobrantesAceptados.has(acta.producto_id);
        await tx.actaDiscrepancia.update({
          where: { id: acta.id },
          data: { estado: rechazada ? 'RECHAZADO' : 'APROBADO', aprobada_por_id: a.aprobadorId, aprobada_en: a.ahora },
        });
      }
    }

    if (a.cxp) {
      await tx.facturaProveedor.create({
        data: {
          proveedor_id: a.cxp.proveedorId,
          numero: a.cxp.numero,
          recepcion_id: rec.id,
          fecha_emision: comoFecha(a.cxp.fechaEmision),
          fecha_vencimiento: comoFecha(a.cxp.fechaVencimiento),
          subtotal: a.cxp.subtotal,
          impuestos: a.cxp.impuestos,
          retenciones: 0,
          total: a.cxp.total,
          saldo: a.cxp.total,
          pronto_pago_pct: a.cxp.prontoPagoPct,
          pronto_pago_hasta: a.cxp.prontoPagoHasta ? comoFecha(a.cxp.prontoPagoHasta) : null,
          fecha_contable: comoFecha(a.fechaContable),
        },
      });
    }

    await tx.recepcion.update({
      where: { id: rec.id },
      data: {
        estado: 'APROBADA',
        aprobada_por_id: a.aprobadorId,
        aprobada_en: a.ahora,
        valor_flete: a.valorFlete,
        valor_seguro: a.valorSeguro,
        observacion: a.observacion,
      },
    });
  }

  async rechazar(id: string, decididaPorId: string, ahora: Date, motivo: string): Promise<Result<void, DomainError>> {
    try {
      await this.prisma.cliente.$transaction(async (tx) => {
        const [r] = await tx.$queryRaw<{ estado: string }[]>`SELECT "estado" FROM "recepcion" WHERE "id" = ${id}::uuid FOR UPDATE`;
        if (r?.estado !== 'PENDIENTE_APROBACION') throw new RechazoTransaccion(domainError('TRANSICION_INVALIDA', 'La recepción ya fue decidida por otro usuario'));
        await tx.actaDiscrepancia.updateMany({ where: { recepcion_id: id, estado: 'PENDIENTE' }, data: { estado: 'RECHAZADO', aprobada_por_id: decididaPorId, aprobada_en: ahora } });
        await tx.recepcion.update({ where: { id }, data: { estado: 'RECHAZADA', observacion: `Rechazada: ${motivo}` } });
      });
      return ok(undefined);
    } catch (e) {
      return traducir(e);
    }
  }

  async listar(
    f: { q?: string | undefined; estado?: EstadoRecepcion | undefined; ordenCompraId?: string | undefined; sucursales: readonly string[] | null },
    limite: number,
  ): Promise<FilaRecepcionResumen[]> {
    const q = f.q?.trim();
    const filas = await this.prisma.cliente.recepcion.findMany({
      where: {
        ...(f.estado ? { estado: f.estado } : {}),
        ...(f.ordenCompraId ? { orden_compra_id: f.ordenCompraId } : {}),
        ...(f.sucursales ? { bodega: { sucursal_id: { in: [...f.sucursales] } } } : {}),
        ...(q
          ? {
              OR: [
                { numero: { contains: q.toUpperCase() } },
                { factura_proveedor_numero: { contains: q.toUpperCase() } },
                { orden_compra: { numero: { contains: q.toUpperCase() } } },
                { orden_compra: { proveedor: { tercero: { razon_social: { contains: q, mode: 'insensitive' as const } } } } },
              ],
            }
          : {}),
      },
      include: incluirResumen,
      orderBy: { creado_en: 'desc' },
      take: limite,
    });
    return filas.map(resumen);
  }

  async detalle(id: string): Promise<FilaRecepcionDetalle | null> {
    const c = this.prisma.cliente;
    const r = await c.recepcion.findUnique({
      where: { id },
      include: {
        ...incluirResumen,
        factura_proveedors: true,
        recepcion_lineas: {
          include: {
            producto: { select: { id: true, sku: true, nombre: true, controla_serie: true, unidad_base: { select: { codigo: true, decimales: true } } } },
            orden_compra_linea: { select: { costo_unitario: true, descuento_pct: true, producto_unidad: { select: { factor_a_base: true, unidad: { select: { codigo: true } } } } } },
          },
          orderBy: { producto: { nombre: 'asc' } },
        },
        acta_discrepancias: {
          include: { producto: { select: { id: true, sku: true, nombre: true, unidad_base: { select: { codigo: true } } } }, aprobada_por: { select: { nombre_completo: true } } },
          orderBy: [{ producto: { nombre: 'asc' } }, { tipo: 'asc' }],
        },
      },
    });
    if (!r) return null;

    const kardex = await c.kardexMovimiento.findMany({
      where: { documento_tipo: 'RECEPCION', documento_id: id },
      select: {
        producto_id: true,
        cantidad: true,
        costo_unitario: true,
        cpp_anterior: true,
        cpp_nuevo: true,
        producto: { select: { sku: true, nombre: true, unidad_base: { select: { codigo: true } }, categoria: { select: { margen_minimo_pct: true } } } },
      },
      orderBy: { id: 'asc' },
    });
    const precios = kardex.length ? await this.preciosVigentes(kardex.map((k) => k.producto_id)) : new Map<string, string>();
    const entrada = new Map(kardex.map((k) => [k.producto_id, k]));

    // Lo esperado de cada línea se reconstruye del acta: contado + faltante − sobrante
    const ajuste = new Map<string, Prisma.Decimal>();
    for (const a of r.acta_discrepancias) {
      if (a.tipo === 'AVERIA') continue;
      const signo = a.tipo === 'FALTANTE' ? 1 : -1;
      ajuste.set(a.producto_id, (ajuste.get(a.producto_id) ?? new Prisma.Decimal(0)).plus(a.cantidad_base.times(signo)));
    }
    const aprobada = r.estado === 'APROBADA';
    const actas: ItemActa[] = r.acta_discrepancias.map((a) => ({
      id: a.id,
      tipo: a.tipo,
      producto: { id: a.producto.id, sku: a.producto.sku, nombre: a.producto.nombre, unidadBase: a.producto.unidad_base.codigo },
      recepcionLineaId: a.recepcion_linea_id,
      cantidadBase: a.cantidad_base.toString(),
      observacion: a.observacion,
      estado: a.estado,
      decididaPor: a.aprobada_por?.nombre_completo ?? null,
      decididaEn: a.aprobada_en?.toISOString() ?? null,
    }));
    const costos: CostoActualizado[] = kardex.map((k) => {
      const margen = k.producto.categoria.margen_minimo_pct.toString();
      const precio = precios.get(k.producto_id) ?? null;
      const m = revisarMargen(k.cpp_nuevo.toString(), margen, precio);
      return {
        producto: { id: k.producto_id, sku: k.producto.sku, nombre: k.producto.nombre, unidadBase: k.producto.unidad_base.codigo },
        costoEntrada: k.costo_unitario.toString(),
        cppAnterior: k.cpp_anterior.toString(),
        cppNuevo: k.cpp_nuevo.toString(),
        margenMinimoPct: margen,
        precioMinimo: m.precioMinimo,
        precioVigente: precio,
        erosiona: m.erosiona,
      };
    });
    const f = r.factura_proveedors[0];
    return {
      ...resumen({ ...r, factura_proveedors: f ? [{ total: f.total }] : [] }),
      remisionProveedor: r.remision_proveedor,
      observacion: r.observacion,
      recibidoPorId: r.recibido_por_id,
      aprobadaEn: r.aprobada_en?.toISOString() ?? null,
      valorFlete: r.valor_flete.toString(),
      valorSeguro: r.valor_seguro.toString(),
      lineasDetalle: r.recepcion_lineas.map((l) => {
        const lo = l.orden_compra_linea;
        const buenas = l.cantidad_contada_base.minus(l.cantidad_averiada_base);
        const esperada = lo ? l.cantidad_contada_base.plus(ajuste.get(l.producto_id) ?? 0) : new Prisma.Decimal(0);
        return {
          id: l.id,
          producto: {
            id: l.producto.id,
            sku: l.producto.sku,
            nombre: l.producto.nombre,
            unidadBase: l.producto.unidad_base.codigo,
            decimales: l.producto.unidad_base.decimales,
            controlaSerie: l.producto.controla_serie,
          },
          lineaOcId: l.orden_compra_linea_id,
          presentacion: lo ? { codigo: lo.producto_unidad.unidad.codigo, factor: lo.producto_unidad.factor_a_base.toString() } : null,
          contadaBase: l.cantidad_contada_base.toString(),
          averiadaBase: l.cantidad_averiada_base.toString(),
          series: l.series_escaneadas,
          esperadaBase: esperada.toString(),
          aceptadaBase: aprobada ? (entrada.get(l.producto_id)?.cantidad.toString() ?? '0') : buenas.toString(),
          costoOcBase: lo ? costoBaseOc(lo.costo_unitario.toString(), lo.descuento_pct.toString(), lo.producto_unidad.factor_a_base.toString()).toString() : null,
          costoEntradaBase: aprobada && entrada.has(l.producto_id) ? l.costo_unitario_base.toString() : null,
        };
      }),
      acta: actas,
      costos,
      cuentaPorPagar: f
        ? {
            id: f.id,
            numero: f.numero,
            fechaEmision: fechaIso(f.fecha_emision),
            fechaVencimiento: fechaIso(f.fecha_vencimiento),
            subtotal: f.subtotal.toString(),
            impuestos: f.impuestos.toString(),
            retenciones: f.retenciones.toString(),
            total: f.total.toString(),
            saldo: f.saldo.toString(),
            prontoPagoPct: f.pronto_pago_pct.toString(),
            prontoPagoHasta: f.pronto_pago_hasta ? fechaIso(f.pronto_pago_hasta) : null,
            estado: f.estado,
          }
        : null,
    };
  }

  /** Menor precio vigente por unidad base (listas y presentaciones activas, sin IVA). */
  private async preciosVigentes(productoIds: readonly string[]): Promise<Map<string, string>> {
    const filas = await this.prisma.cliente.$queryRaw<{ producto_id: string; precio: Prisma.Decimal }[]>`
      SELECT pu."producto_id", MIN(i."precio" / pu."factor_a_base") AS "precio"
      FROM "lista_precio_item" i
      JOIN "lista_precio" lp ON lp."id" = i."lista_precio_id" AND lp."estado" = 'ACTIVO'
      JOIN "producto_unidad" pu ON pu."id" = i."producto_unidad_id" AND pu."estado" = 'ACTIVO'
      WHERE pu."producto_id" = ANY(${[...productoIds]}::uuid[])
      GROUP BY pu."producto_id"`;
    return new Map(filas.map((f) => [f.producto_id, f.precio.toDecimalPlaces(6).toString()]));
  }
}