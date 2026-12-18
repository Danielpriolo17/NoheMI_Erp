import { Injectable } from '@nestjs/common';
import { Prisma } from '@nohemi/db';
import type { CuentaInvestigacion, DecisionInvestigacion, ResponsableTransporte, ResumenTraslados, TrasladoResumen } from '@nohemi/contracts';
import { type DomainError, type Result, dec, dinero, domainError, err, ok } from '@nohemi/domain-core';
import { traducirErrorBaseDatos } from '../../../comun/errores/errores-base-datos';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import type {
  BodegaTrasladable, ContextoDespacho, CuentaParaResolver, DespachoPersistible, FilaTrasladoDetalle, MovimientoPlaneado, OperacionTraslado, TrasladoParaRecibir,
  TrasladosRepositorio,
} from '../aplicacion/puertos';
import type { ResultadoRecepcionTraslado } from '../dominio/traslados';
import { RechazoTransaccion, type Transaccion, registrarMovimientos } from './motor-kardex';

const fechaIso = (d: Date) => d.toISOString().slice(0, 10);
const comoFecha = (iso: string) => new Date(`${iso}T00:00:00Z`);
const NOMBRE_VIRTUAL = { TRANSITO: ['TRA', 'En tránsito'], INVESTIGACION: ['INV', 'Investigación de faltantes'] } as const;

const bodegaSel = { select: { id: true, codigo: true, nombre: true, sucursal_id: true, sucursal: { select: { nombre: true } } } } as const;
const incluirResumen = {
  bodega_origen: bodegaSel,
  bodega_destino: bodegaSel,
  despachado_por: { select: { nombre_completo: true } },
  responsable_transporte: { select: { nombre_completo: true } },
  recibido_por: { select: { nombre_completo: true } },
  traslado_lineas: { select: { cantidad_enviada_base: true, costo_unitario: true } },
  _count: { select: { cuenta_investigacions: { where: { estado: 'PENDIENTE' as const } } } },
} satisfies Prisma.TrasladoInclude;
type FilaResumen = Prisma.TrasladoGetPayload<{ include: typeof incluirResumen }>;

function resumen(t: FilaResumen, ahora: Date): TrasladoResumen {
  const bodega = (b: FilaResumen['bodega_origen']) => ({ id: b.id, codigo: b.codigo, nombre: b.nombre, sucursal: b.sucursal.nombre });
  const valor = t.traslado_lineas.reduce((x, l) => x.plus(l.cantidad_enviada_base.times(l.costo_unitario)), new Prisma.Decimal(0));
  return {
    id: t.id,
    numero: t.numero,
    estado: t.estado,
    origen: bodega(t.bodega_origen),
    destino: bodega(t.bodega_destino),
    despachadoPor: t.despachado_por.nombre_completo,
    responsableTransporte: t.responsable_transporte.nombre_completo,
    recibidoPor: t.recibido_por?.nombre_completo ?? null,
    despachadoEn: t.despachado_en.toISOString(),
    limiteConfirmacion: t.limite_confirmacion.toISOString(),
    recibidoEn: t.recibido_en?.toISOString() ?? null,
    vencido: t.estado === 'EN_TRANSITO' && t.limite_confirmacion < ahora,
    lineas: t.traslado_lineas.length,
    investigacionesPendientes: t._count.cuenta_investigacions,
    valor: dinero(dec(valor.toString())).toString(),
  };
}

const incluirCuenta = {
  traslado: { select: { id: true, numero: true } },
  producto: { select: { id: true, sku: true, nombre: true, unidad_base: { select: { codigo: true } } } },
  responsable: { select: { id: true, nombre_completo: true } },
  resuelta_por: { select: { nombre_completo: true } },
} satisfies Prisma.CuentaInvestigacionInclude;
function cuenta(c: Prisma.CuentaInvestigacionGetPayload<{ include: typeof incluirCuenta }>): CuentaInvestigacion {
  return {
    id: c.id,
    traslado: { id: c.traslado.id, numero: c.traslado.numero },
    producto: { id: c.producto.id, sku: c.producto.sku, nombre: c.producto.nombre, unidadBase: c.producto.unidad_base.codigo },
    responsable: { id: c.responsable.id, nombre: c.responsable.nombre_completo },
    cantidadBase: c.cantidad_base.toString(),
    series: c.series,
    valor: c.valor.toString(),
    estado: c.estado,
    resolucion: c.resolucion,
    resueltaPor: c.resuelta_por?.nombre_completo ?? null,
    resueltaEn: c.resuelta_en?.toISOString() ?? null,
    creadoEn: c.creado_en.toISOString(),
  };
}

function traducir(e: unknown): Result<never, DomainError> {
  if (e instanceof RechazoTransaccion) return err(e.error);
  const t = traducirErrorBaseDatos(e);
  if (t) return err(t);
  throw e;
}

/** Bodega virtual de la sucursal (En Tránsito o Investigación); se crea la primera vez. */
async function bodegaVirtual(tx: Transaccion, sucursalId: string, tipo: 'TRANSITO' | 'INVESTIGACION'): Promise<string> {
  const [sufijo, nombre] = NOMBRE_VIRTUAL[tipo];
  await tx.$executeRaw`
    INSERT INTO "bodega" ("id", "sucursal_id", "codigo", "nombre", "tipo", "es_virtual", "estado", "creado_en", "actualizado_en")
    SELECT gen_random_uuid(), s."id", left(s."codigo", 16) || '-' || ${sufijo}, ${nombre}, ${tipo}::"TipoBodega", true, 'ACTIVO', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    FROM "sucursal" s WHERE s."id" = ${sucursalId}::uuid
    ON CONFLICT ("sucursal_id", "tipo") WHERE "tipo" IN ('TRANSITO', 'INVESTIGACION') DO NOTHING`;
  const b = await tx.bodega.findFirstOrThrow({ where: { sucursal_id: sucursalId, tipo }, select: { id: true } });
  return b.id;
}

/** Mueve series entre bodegas dejando su rastro (RF-09). */
async function moverSeries(
  tx: Transaccion,
  productoId: string,
  numeros: readonly string[],
  destino: { bodegaId: string | null; estado: 'EN_STOCK' | 'DADA_DE_BAJA' },
  doc: { id: string; numero: string; usuarioId: string },
) {
  for (const numero of numeros) {
    const serie = await tx.serie.findUniqueOrThrow({ where: { producto_id_numero: { producto_id: productoId, numero } }, select: { id: true, estado: true } });
    await tx.serie.update({ where: { id: serie.id }, data: { bodega_id: destino.bodegaId, estado: destino.estado } });
    await tx.serieMovimiento.create({
      data: {
        serie_id: serie.id,
        estado_anterior: serie.estado,
        estado_nuevo: destino.estado,
        bodega_id: destino.bodegaId,
        documento_tipo: 'TRASLADO',
        documento_id: doc.id,
        documento_numero: doc.numero,
        usuario_id: doc.usuarioId,
      },
    });
  }
}

/** Par salida/entrada de un traslado interno: la entrada queda al CPP vigente (no lo altera). */
const mover = (productoId: string, desde: string, hacia: string, cantidad: string): MovimientoPlaneado[] => [
  { productoId, bodegaId: desde, tipo: 'SALIDA_TRASLADO', naturaleza: 'SALIDA', cantidad },
  { productoId, bodegaId: hacia, tipo: 'ENTRADA_TRASLADO', naturaleza: 'ENTRADA', cantidad },
];

@Injectable()
export class PrismaTrasladosRepositorio implements TrasladosRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  async horasConfirmacion(): Promise<unknown> {
    return (await this.prisma.cliente.parametroSistema.findUnique({ where: { clave: 'traslados.horas_confirmacion' } }))?.valor ?? null;
  }

  async contextoDespacho(origenId: string, destinoId: string, responsableId: string, productoIds: readonly string[], series: readonly string[]): Promise<ContextoDespacho> {
    const c = this.prisma.cliente;
    const bodega = (id: string) => c.bodega.findUnique({ where: { id }, select: { id: true, codigo: true, nombre: true, sucursal_id: true, es_virtual: true, estado: true } });
    const [origen, destino, responsable, productos, saldos, enOrigen] = await Promise.all([
      bodega(origenId),
      bodega(destinoId),
      c.usuario.findUnique({ where: { id: responsableId }, select: { id: true, estado: true } }),
      c.producto.findMany({
        where: { id: { in: [...productoIds] } },
        select: { id: true, sku: true, estado: true, es_kit: true, controla_serie: true, unidad_base: { select: { decimales: true } } },
      }),
      c.inventarioSaldo.findMany({ where: { bodega_id: origenId, producto_id: { in: [...productoIds] } }, select: { producto_id: true, disponible: true } }),
      series.length
        ? c.serie.findMany({ where: { bodega_id: origenId, estado: 'EN_STOCK', producto_id: { in: [...productoIds] }, numero: { in: [...series] } }, select: { producto_id: true, numero: true } })
        : Promise.resolve([]),
    ]);
    const aBodega = (b: Awaited<ReturnType<typeof bodega>>): BodegaTrasladable | null =>
      b ? { id: b.id, codigo: b.codigo, nombre: b.nombre, sucursalId: b.sucursal_id, esVirtual: b.es_virtual, activa: b.estado === 'ACTIVO' } : null;
    return {
      origen: aBodega(origen),
      destino: aBodega(destino),
      responsable: responsable ? { id: responsable.id, activo: responsable.estado === 'ACTIVO' } : null,
      productos: new Map(
        productos.map((p) => [p.id, { sku: p.sku, decimales: p.unidad_base.decimales, controlaSerie: p.controla_serie, esKit: p.es_kit, activo: p.estado === 'ACTIVO' }]),
      ),
      disponibles: new Map(saldos.map((x) => [x.producto_id, x.disponible.toString()])),
      seriesEnOrigen: new Set(enOrigen.map((x) => `${x.producto_id}|${x.numero}`)),
    };
  }

  async despachar(d: DespachoPersistible): Promise<Result<{ id: string; numero: string }, DomainError>> {
    try {
      const r = await this.prisma.cliente.$transaction(
        async (tx) => {
          const transitoId = await bodegaVirtual(tx, d.destino.sucursalId, 'TRANSITO');
          const [{ n }] = await tx.$queryRaw<[{ n: bigint }]>`SELECT nextval('traslado_numero_seq') AS n`;
          const numero = `TR-${String(n).padStart(6, '0')}`;
          const t = await tx.traslado.create({
            data: {
              numero,
              bodega_origen_id: d.origen.id,
              bodega_destino_id: d.destino.id,
              bodega_transito_id: transitoId,
              despachado_por_id: d.usuarioId,
              responsable_transporte_id: d.responsableId,
              transportador: d.transportador,
              vehiculo_placa: d.vehiculoPlaca,
              limite_confirmacion: d.limite,
              despachado_en: d.ahora,
              fecha_contable: comoFecha(d.fechaContable),
            },
            select: { id: true },
          });
          const doc = { tipo: 'TRASLADO' as const, id: t.id, numero, usuarioId: d.usuarioId, terminalId: d.terminalId, fechaContable: d.fechaContable };
          const resultados = await registrarMovimientos(
            tx,
            doc,
            d.lineas.flatMap((l) => mover(l.productoId, d.origen.id, transitoId, l.cantidadBase)),
          );
          await tx.trasladoLinea.createMany({
            data: d.lineas.map((l, i) => ({
              traslado_id: t.id,
              producto_id: l.productoId,
              cantidad_enviada_base: l.cantidadBase,
              // Costo de la salida del origen (CPP vigente al despachar)
              costo_unitario: resultados[i * 2]?.costoUnitario ?? '0',
              series_enviadas: [...l.series],
            })),
          });
          for (const l of d.lineas) {
            await moverSeries(tx, l.productoId, l.series, { bodegaId: transitoId, estado: 'EN_STOCK' }, { id: t.id, numero, usuarioId: d.usuarioId });
          }
          return { id: t.id, numero };
        },
        { timeout: 30_000, maxWait: 10_000 },
      );
      return ok(r);
    } catch (e) {
      return traducir(e);
    }
  }

  async paraRecibir(id: string): Promise<TrasladoParaRecibir | null> {
    const t = await this.prisma.cliente.traslado.findUnique({
      where: { id },
      include: {
        bodega_origen: { select: { sucursal_id: true } },
        bodega_destino: { select: { sucursal_id: true } },
        traslado_lineas: { include: { producto: { select: { sku: true, controla_serie: true, unidad_base: { select: { decimales: true } } } } } },
      },
    });
    if (!t) return null;
    return {
      id: t.id,
      numero: t.numero,
      estado: t.estado,
      origenSucursalId: t.bodega_origen.sucursal_id,
      destinoSucursalId: t.bodega_destino.sucursal_id,
      despachadoPorId: t.despachado_por_id,
      responsableTransporteId: t.responsable_transporte_id,
      lineas: t.traslado_lineas.map((l) => ({
        productoId: l.producto_id,
        sku: l.producto.sku,
        decimales: l.producto.unidad_base.decimales,
        controlaSerie: l.producto.controla_serie,
        enviadaBase: l.cantidad_enviada_base.toString(),
        costoUnitario: l.costo_unitario.toString(),
        series: l.series_enviadas,
      })),
    };
  }

  /** Bloquea el traslado y comprueba que siga en tránsito. */
  private async bloquear(tx: Transaccion, id: string) {
    const [t] = await tx.$queryRaw<{ estado: string }[]>`SELECT "estado" FROM "traslado" WHERE "id" = ${id}::uuid FOR UPDATE`;
    if (t?.estado !== 'EN_TRANSITO') throw new RechazoTransaccion(domainError('TRANSICION_INVALIDA', 'El traslado ya no está en tránsito'));
    return tx.traslado.findUniqueOrThrow({
      where: { id },
      select: {
        numero: true,
        bodega_origen_id: true,
        bodega_destino_id: true,
        bodega_transito_id: true,
        responsable_transporte_id: true,
        bodega_destino: { select: { sucursal_id: true } },
        traslado_lineas: { select: { id: true, producto_id: true, cantidad_enviada_base: true, series_enviadas: true } },
      },
    });
  }

  async recibir(id: string, r: ResultadoRecepcionTraslado, op: OperacionTraslado): Promise<Result<void, DomainError>> {
    try {
      await this.prisma.cliente.$transaction(
        async (tx) => {
          const t = await this.bloquear(tx, id);
          const investigacionId = r.faltantes.length ? await bodegaVirtual(tx, t.bodega_destino.sucursal_id, 'INVESTIGACION') : null;
          const doc = { tipo: 'TRASLADO' as const, id, numero: t.numero, usuarioId: op.usuarioId, terminalId: op.terminalId, fechaContable: op.fechaContable };
          const porProducto = new Map(r.lineas.map((l) => [l.productoId, l]));
          const movimientos: MovimientoPlaneado[] = [];
          for (const l of t.traslado_lineas) {
            const x = porProducto.get(l.producto_id);
            if (!x) continue;
            const enviada = l.cantidad_enviada_base.toString();
            movimientos.push({ productoId: l.producto_id, bodegaId: t.bodega_transito_id, tipo: 'SALIDA_TRASLADO', naturaleza: 'SALIDA', cantidad: enviada });
            if (dec(x.recibidaBase).gt(0)) movimientos.push({ productoId: l.producto_id, bodegaId: t.bodega_destino_id, tipo: 'ENTRADA_TRASLADO', naturaleza: 'ENTRADA', cantidad: x.recibidaBase });
            if (investigacionId && dec(x.faltanteBase).gt(0)) {
              movimientos.push({ productoId: l.producto_id, bodegaId: investigacionId, tipo: 'ENTRADA_TRASLADO', naturaleza: 'ENTRADA', cantidad: x.faltanteBase });
            }
          }
          await registrarMovimientos(tx, doc, movimientos);
          for (const l of t.traslado_lineas) {
            const x = porProducto.get(l.producto_id);
            if (!x) continue;
            await tx.trasladoLinea.update({ where: { id: l.id }, data: { cantidad_recibida_base: x.recibidaBase, series_recibidas: [...x.seriesRecibidas] } });
            const serieDoc = { id, numero: t.numero, usuarioId: op.usuarioId };
            await moverSeries(tx, l.producto_id, x.seriesRecibidas, { bodegaId: t.bodega_destino_id, estado: 'EN_STOCK' }, serieDoc);
            if (investigacionId) await moverSeries(tx, l.producto_id, x.seriesFaltantes, { bodegaId: investigacionId, estado: 'EN_STOCK' }, serieDoc);
          }
          if (r.faltantes.length) {
            await tx.cuentaInvestigacion.createMany({
              data: r.faltantes.map((f) => ({
                traslado_id: id,
                responsable_id: t.responsable_transporte_id,
                producto_id: f.productoId,
                cantidad_base: f.cantidadBase,
                valor: f.valor,
                series: [...(porProducto.get(f.productoId)?.seriesFaltantes ?? [])],
              })),
            });
          }
          await tx.traslado.update({
            where: { id },
            data: { estado: r.faltantes.length ? 'RECIBIDO_CON_DIFERENCIA' : 'RECIBIDO', recibido_por_id: op.usuarioId, recibido_en: op.ahora },
          });
        },
        { timeout: 30_000, maxWait: 10_000 },
      );
      return ok(undefined);
    } catch (e) {
      return traducir(e);
    }
  }

  async anular(id: string, motivo: string, op: OperacionTraslado): Promise<Result<void, DomainError>> {
    try {
      await this.prisma.cliente.$transaction(
        async (tx) => {
          const t = await this.bloquear(tx, id);
          const doc = { tipo: 'TRASLADO' as const, id, numero: t.numero, usuarioId: op.usuarioId, terminalId: op.terminalId, fechaContable: op.fechaContable };
          await registrarMovimientos(
            tx,
            doc,
            t.traslado_lineas.flatMap((l) => mover(l.producto_id, t.bodega_transito_id, t.bodega_origen_id, l.cantidad_enviada_base.toString())),
          );
          for (const l of t.traslado_lineas) {
            await moverSeries(tx, l.producto_id, l.series_enviadas, { bodegaId: t.bodega_origen_id, estado: 'EN_STOCK' }, { id, numero: t.numero, usuarioId: op.usuarioId });
          }
          await tx.traslado.update({ where: { id }, data: { estado: 'ANULADO', observacion: `Anulado: ${motivo}` } });
        },
        { timeout: 30_000, maxWait: 10_000 },
      );
      return ok(undefined);
    } catch (e) {
      return traducir(e);
    }
  }

  async cuenta(id: string): Promise<CuentaParaResolver | null> {
    const c = await this.prisma.cliente.cuentaInvestigacion.findUnique({
      where: { id },
      select: { id: true, estado: true, responsable_id: true, traslado: { select: { numero: true, bodega_destino: { select: { sucursal_id: true } } } } },
    });
    return c ? { id: c.id, estado: c.estado, responsableId: c.responsable_id, destinoSucursalId: c.traslado.bodega_destino.sucursal_id, trasladoNumero: c.traslado.numero } : null;
  }

  async resolver(id: string, decision: DecisionInvestigacion, resolucion: string, op: OperacionTraslado): Promise<Result<void, DomainError>> {
    try {
      await this.prisma.cliente.$transaction(
        async (tx) => {
          const [fila] = await tx.$queryRaw<{ estado: string }[]>`SELECT "estado" FROM "cuenta_investigacion" WHERE "id" = ${id}::uuid FOR UPDATE`;
          if (fila?.estado !== 'PENDIENTE') throw new RechazoTransaccion(domainError('TRANSICION_INVALIDA', 'La cuenta de investigación ya fue resuelta'));
          const c = await tx.cuentaInvestigacion.findUniqueOrThrow({
            where: { id },
            select: {
              producto_id: true,
              cantidad_base: true,
              series: true,
              traslado: { select: { id: true, numero: true, bodega_destino_id: true, bodega_destino: { select: { sucursal_id: true } } } },
            },
          });
          const investigacionId = await bodegaVirtual(tx, c.traslado.bodega_destino.sucursal_id, 'INVESTIGACION');
          const doc = { tipo: 'TRASLADO' as const, id: c.traslado.id, numero: c.traslado.numero, usuarioId: op.usuarioId, terminalId: op.terminalId, fechaContable: op.fechaContable };
          const serieDoc = { id: c.traslado.id, numero: c.traslado.numero, usuarioId: op.usuarioId };
          const q = c.cantidad_base.toString();
          if (decision === 'ENCONTRADO') {
            await registrarMovimientos(tx, doc, mover(c.producto_id, investigacionId, c.traslado.bodega_destino_id, q));
            await moverSeries(tx, c.producto_id, c.series, { bodegaId: c.traslado.bodega_destino_id, estado: 'EN_STOCK' }, serieDoc);
          } else {
            // Pérdida a cargo del responsable: sale del inventario al CPP vigente
            await registrarMovimientos(tx, doc, [{ productoId: c.producto_id, bodegaId: investigacionId, tipo: 'SALIDA_AJUSTE', naturaleza: 'SALIDA', cantidad: q }]);
            await moverSeries(tx, c.producto_id, c.series, { bodegaId: null, estado: 'DADA_DE_BAJA' }, serieDoc);
          }
          await tx.cuentaInvestigacion.update({
            where: { id },
            data: { estado: decision === 'ENCONTRADO' ? 'RECHAZADO' : 'APROBADO', resolucion, resuelta_por_id: op.usuarioId, resuelta_en: op.ahora },
          });
        },
        { timeout: 30_000, maxWait: 10_000 },
      );
      return ok(undefined);
    } catch (e) {
      return traducir(e);
    }
  }

  private dondeSucursales(sucursales: readonly string[] | null): Prisma.TrasladoWhereInput {
    return sucursales
      ? { OR: [{ bodega_origen: { sucursal_id: { in: [...sucursales] } } }, { bodega_destino: { sucursal_id: { in: [...sucursales] } } }] }
      : {};
  }

  async listar(
    f: { q?: string | undefined; estado?: TrasladoResumen['estado'] | 'VENCIDOS' | undefined; bodegaId?: string | undefined; sucursales: readonly string[] | null },
    ahora: Date,
    limite: number,
  ): Promise<TrasladoResumen[]> {
    const q = f.q?.trim();
    const filas = await this.prisma.cliente.traslado.findMany({
      where: {
        AND: [
          this.dondeSucursales(f.sucursales),
          f.estado === 'VENCIDOS' ? { estado: 'EN_TRANSITO', limite_confirmacion: { lt: ahora } } : f.estado ? { estado: f.estado } : {},
          f.bodegaId ? { OR: [{ bodega_origen_id: f.bodegaId }, { bodega_destino_id: f.bodegaId }] } : {},
          q
            ? {
                OR: [
                  { numero: { contains: q.toUpperCase() } },
                  { vehiculo_placa: { contains: q.toUpperCase() } },
                  { traslado_lineas: { some: { producto: { sku: { startsWith: q.toUpperCase() } } } } },
                ],
              }
            : {},
        ],
      },
      include: incluirResumen,
      orderBy: { despachado_en: 'desc' },
      take: limite,
    });
    return filas.map((t) => resumen(t, ahora));
  }

  async detalle(id: string, ahora: Date): Promise<FilaTrasladoDetalle | null> {
    const t = await this.prisma.cliente.traslado.findUnique({
      where: { id },
      include: {
        ...incluirResumen,
        traslado_lineas: {
          include: { producto: { select: { id: true, sku: true, nombre: true, controla_serie: true, unidad_base: { select: { codigo: true, decimales: true } } } } },
          orderBy: { producto: { nombre: 'asc' } },
        },
        cuenta_investigacions: { include: incluirCuenta, orderBy: { creado_en: 'asc' } },
      },
    });
    if (!t) return null;
    return {
      ...resumen(t, ahora),
      despachadoPorId: t.despachado_por_id,
      responsableTransporteId: t.responsable_transporte_id,
      recibidoPorId: t.recibido_por_id,
      transportador: t.transportador,
      vehiculoPlaca: t.vehiculo_placa,
      observacion: t.observacion,
      fechaContable: fechaIso(t.fecha_contable),
      origenSucursalId: t.bodega_origen.sucursal_id,
      destinoSucursalId: t.bodega_destino.sucursal_id,
      lineasDetalle: t.traslado_lineas.map((l) => ({
        id: l.id,
        producto: {
          id: l.producto.id,
          sku: l.producto.sku,
          nombre: l.producto.nombre,
          unidadBase: l.producto.unidad_base.codigo,
          decimales: l.producto.unidad_base.decimales,
          controlaSerie: l.producto.controla_serie,
        },
        enviadaBase: l.cantidad_enviada_base.toString(),
        seriesEnviadas: l.series_enviadas,
        recibidaBase: l.cantidad_recibida_base?.toString() ?? null,
        seriesRecibidas: l.series_recibidas,
        costoUnitario: l.costo_unitario.toString(),
      })),
      investigacion: t.cuenta_investigacions.map(cuenta),
    };
  }

  async investigaciones(estado: 'PENDIENTE' | 'RESUELTAS' | 'TODAS', sucursales: readonly string[] | null, limite: number): Promise<CuentaInvestigacion[]> {
    const filas = await this.prisma.cliente.cuentaInvestigacion.findMany({
      where: {
        ...(estado === 'PENDIENTE' ? { estado: 'PENDIENTE' } : estado === 'RESUELTAS' ? { estado: { not: 'PENDIENTE' } } : {}),
        ...(sucursales ? { traslado: { bodega_destino: { sucursal_id: { in: [...sucursales] } } } } : {}),
      },
      include: incluirCuenta,
      orderBy: { creado_en: 'desc' },
      take: limite,
    });
    return filas.map(cuenta);
  }

  async resumen(sucursales: readonly string[] | null, ahora: Date): Promise<ResumenTraslados> {
    const c = this.prisma.cliente;
    const donde = this.dondeSucursales(sucursales);
    const [enTransito, vencidos, investigacionesPendientes] = await Promise.all([
      c.traslado.count({ where: { AND: [donde, { estado: 'EN_TRANSITO' }] } }),
      c.traslado.count({ where: { AND: [donde, { estado: 'EN_TRANSITO', limite_confirmacion: { lt: ahora } }] } }),
      c.cuentaInvestigacion.count({ where: { estado: 'PENDIENTE', ...(sucursales ? { traslado: { bodega_destino: { sucursal_id: { in: [...sucursales] } } } } : {}) } }),
    ]);
    return { enTransito, vencidos, investigacionesPendientes };
  }

  async responsables(q: string | undefined): Promise<ResponsableTransporte[]> {
    const texto = q?.trim();
    const usuarios = await this.prisma.cliente.usuario.findMany({
      where: {
        estado: 'ACTIVO',
        ...(texto ? { OR: [{ nombre_completo: { contains: texto, mode: 'insensitive' as const } }, { username: { contains: texto, mode: 'insensitive' as const } }] } : {}),
      },
      select: { id: true, nombre_completo: true, usuario_rol_usuario: { select: { rol: { select: { nombre: true } } } } },
      orderBy: { nombre_completo: 'asc' },
      take: 50,
    });
    return usuarios.map((u) => ({ id: u.id, nombre: u.nombre_completo, rol: u.usuario_rol_usuario.map((r) => r.rol.nombre).join(', ') }));
  }
}