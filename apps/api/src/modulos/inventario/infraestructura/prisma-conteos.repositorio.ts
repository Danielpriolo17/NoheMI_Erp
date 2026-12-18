import { Injectable } from '@nestjs/common';
import { Prisma } from '@nohemi/db';
import type { AlcanceConteoValidado, EstadoConteo, FiltroConteos, ResumenConteos } from '@nohemi/contracts';
import { type DomainError, type Result, dec, err, ok } from '@nohemi/domain-core';
import { traducirErrorBaseDatos } from '../../../comun/errores/errores-base-datos';
import { PrismaService } from '../../../infra/prisma/prisma.service';
import type {
  AprobacionPersistible, BodegaConteo, CabeceraConteo, CandidatoConteo, ConteoPersistible, ConteosRepositorio, ExactitudPorClase, FilaConteoDetalle,
  FilaConteoResumen, FilaLineaConteo, LineaParaRegistrar, MovimientoPlaneado,
} from '../aplicacion/puertos';
import { estadoSerieTrasAjuste, tipoKardexAjuste } from '../dominio/ajustes';
import type { ClaseAbc, Evaluacion, LineaConDiferencia, LineaEvaluable, MotivoDiferencia, SerieConocida } from '../dominio/conteos';
import { RechazoTransaccion, type Transaccion, registrarMovimientos } from './motor-kardex';

const ABIERTOS: EstadoConteo[] = ['EN_CONTEO', 'EN_RECONTEO', 'PENDIENTE_APROBACION'];
const texto = (d: Prisma.Decimal | null) => (d === null ? null : d.toString());
const persona = (u: { id: string; nombre_completo: string } | null) => (u ? { id: u.id, nombre: u.nombre_completo } : null);

/** Ejecuta en transacción y convierte rechazos de dominio y errores de PostgreSQL en Result. */
async function enTransaccion<T>(prisma: PrismaService, fn: (tx: Transaccion) => Promise<T>): Promise<Result<T, DomainError>> {
  try {
    return ok(await prisma.cliente.$transaction(fn, { timeout: 60_000, maxWait: 10_000 }));
  } catch (e) {
    if (e instanceof RechazoTransaccion) return err(e.error);
    const traducido = traducirErrorBaseDatos(e);
    if (traducido) return err(traducido);
    throw e;
  }
}

/** Bloquea el conteo y exige el estado esperado: si otro usuario cerró la ronda, se rechaza. */
async function bloquear(tx: Transaccion, id: string, estados: readonly EstadoConteo[], modo: 'SHARE' | 'UPDATE') {
  const filas =
    modo === 'UPDATE'
      ? await tx.$queryRaw<{ estado: EstadoConteo; numero: string }[]>`SELECT "estado", "numero" FROM "conteo_ciclico" WHERE "id" = ${id}::uuid FOR UPDATE`
      : await tx.$queryRaw<{ estado: EstadoConteo; numero: string }[]>`SELECT "estado", "numero" FROM "conteo_ciclico" WHERE "id" = ${id}::uuid FOR SHARE`;
  const c = filas[0];
  if (!c) throw new RechazoTransaccion({ codigo: 'NO_ENCONTRADO', mensaje: 'El conteo no existe' });
  if (!estados.includes(c.estado)) {
    throw new RechazoTransaccion({ codigo: 'TRANSICION_INVALIDA', mensaje: `El conteo ${c.numero} cambió de estado: recargue la página` });
  }
  return c;
}

type FilaLista = {
  id: string;
  numero: string;
  estado: EstadoConteo;
  es_urgente: boolean;
  alcance: unknown;
  corte_en: Date;
  aprobado_en: Date | null;
  creado_por_id: string;
  creado_por: string;
  bodega_id: string;
  bodega_codigo: string;
  bodega_nombre: string;
  sucursal_id: string;
  sucursal: string;
  lineas: bigint;
  contadas: bigint;
  a_reconteo: bigint;
  exactas: bigint;
  evaluadas: bigint;
  valor_neto: Prisma.Decimal | null;
};

/** Cabecera del conteo con los agregados de sus líneas (avance, IRA y neto valorizado). */
const consultaLista = (donde: Prisma.Sql) => Prisma.sql`
  SELECT cc."id", cc."numero", cc."estado", cc."es_urgente", cc."alcance", cc."corte_en", cc."aprobado_en", cc."creado_por_id",
    u."nombre_completo" AS "creado_por", b."id" AS "bodega_id", b."codigo" AS "bodega_codigo", b."nombre" AS "bodega_nombre",
    s."id" AS "sucursal_id", s."nombre" AS "sucursal",
    count(l."id") AS "lineas",
    count(l."id") FILTER (WHERE CASE WHEN cc."estado" = 'EN_RECONTEO' THEN l."requiere_reconteo" AND l."conteo_2" IS NOT NULL ELSE l."conteo_1" IS NOT NULL END) AS "contadas",
    count(l."id") FILTER (WHERE l."requiere_reconteo") AS "a_reconteo",
    count(l."id") FILTER (WHERE l."exacta") AS "exactas",
    count(l."id") FILTER (WHERE l."exacta" IS NOT NULL) AS "evaluadas",
    round(sum(l."diferencia_final" * coalesce(l."costo_unitario", p."cpp")), 2) AS "valor_neto"
  FROM "conteo_ciclico" cc
  JOIN "bodega" b ON b."id" = cc."bodega_id"
  JOIN "sucursal" s ON s."id" = b."sucursal_id"
  JOIN "usuario" u ON u."id" = cc."creado_por_id"
  LEFT JOIN "conteo_linea" l ON l."conteo_id" = cc."id"
  LEFT JOIN "producto" p ON p."id" = l."producto_id"
  WHERE ${donde}
  GROUP BY cc."id", u."nombre_completo", b."id", s."id"`;

const aResumen = (f: FilaLista): FilaConteoResumen => ({
  id: f.id,
  numero: f.numero,
  bodega: { id: f.bodega_id, codigo: f.bodega_codigo, nombre: f.bodega_nombre, sucursal: f.sucursal },
  sucursalId: f.sucursal_id,
  estado: f.estado,
  urgente: f.es_urgente,
  alcance: f.alcance,
  lineas: Number(f.lineas),
  contadas: Number(f.contadas),
  aReconteo: Number(f.a_reconteo),
  creadoPor: { id: f.creado_por_id, nombre: f.creado_por },
  corteEn: f.corte_en.toISOString(),
  aprobadoEn: f.aprobado_en?.toISOString() ?? null,
  exactas: Number(f.exactas),
  evaluadas: Number(f.evaluadas),
  valorNeto: f.valor_neto === null ? null : f.valor_neto.toFixed(2),
});

@Injectable()
export class PrismaConteosRepositorio implements ConteosRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  async bodega(id: string): Promise<BodegaConteo | null> {
    const b = await this.prisma.cliente.bodega.findUnique({ where: { id }, select: { id: true, codigo: true, sucursal_id: true, es_virtual: true, estado: true } });
    return b ? { id: b.id, codigo: b.codigo, sucursalId: b.sucursal_id, esVirtual: b.es_virtual, activa: b.estado === 'ACTIVO' } : null;
  }

  private async parametro(clave: string): Promise<unknown> {
    return (await this.prisma.cliente.parametroSistema.findUnique({ where: { clave } }))?.valor ?? null;
  }

  frecuencias() {
    return this.parametro('conteos.frecuencia_dias');
  }

  cuentas() {
    return this.parametro('contabilidad.cuentas_ajuste_inventario');
  }

  async nombresCategorias(ids: readonly string[]): Promise<string[]> {
    if (!ids.length) return [];
    const c = await this.prisma.cliente.categoria.findMany({ where: { id: { in: [...ids] } }, select: { nombre: true }, orderBy: { nombre: 'asc' } });
    return c.map((x) => x.nombre);
  }

  async seleccionar(a: AlcanceConteoValidado, f: Readonly<Record<ClaseAbc, number>>, ahora: Date): Promise<CandidatoConteo[]> {
    const b = a.bodegaId;
    const condiciones: Prisma.Sql[] = [
      Prisma.sql`p."estado" = 'ACTIVO'`,
      Prisma.sql`NOT p."es_kit"`,
      Prisma.sql`(coalesce(s."fisico", 0) <> 0 OR EXISTS (
        SELECT 1 FROM "producto_ubicacion" pu JOIN "ubicacion" u ON u."id" = pu."ubicacion_id"
        WHERE pu."producto_id" = p."id" AND u."bodega_id" = ${b}::uuid) OR p."id" = ANY(${a.productoIds}::uuid[]))`,
    ];
    if (a.productoIds.length) condiciones.push(Prisma.sql`p."id" = ANY(${a.productoIds}::uuid[])`);
    if (a.clases.length) condiciones.push(Prisma.sql`coalesce(p."clasificacion_abc"::text, 'C') = ANY(${a.clases}::text[])`);
    if (a.categoriaIds.length) condiciones.push(Prisma.sql`p."categoria_id" IN (SELECT "id" FROM cats)`);
    if (a.pasillos.length) {
      condiciones.push(Prisma.sql`EXISTS (
        SELECT 1 FROM "producto_ubicacion" pu JOIN "ubicacion" u ON u."id" = pu."ubicacion_id"
        WHERE pu."producto_id" = p."id" AND u."bodega_id" = ${b}::uuid AND upper(u."pasillo") = ANY(${a.pasillos.map((x) => x.toUpperCase())}::text[]))`);
    }
    if (a.soloVencidos) {
      condiciones.push(Prisma.sql`(ul."en" IS NULL OR ul."en" < ${ahora}::timestamptz - make_interval(days => CASE coalesce(p."clasificacion_abc"::text, 'C')
        WHEN 'A' THEN ${f.A}::int WHEN 'B' THEN ${f.B}::int ELSE ${f.C}::int END))`);
    }
    const filas = await this.prisma.cliente.$queryRaw<
      { id: string; clase: ClaseAbc | null; tolerancia: Prisma.Decimal; ubicacion_id: string | null; en_otro: boolean }[]
    >`
      WITH RECURSIVE cats AS (
        SELECT "id" FROM "categoria" WHERE "id" = ANY(${a.categoriaIds}::uuid[])
        UNION SELECT c."id" FROM "categoria" c JOIN cats ON c."padre_id" = cats."id"
      ),
      ultimo AS (
        SELECT l."producto_id", max(cc."aprobado_en") AS "en"
        FROM "conteo_linea" l JOIN "conteo_ciclico" cc ON cc."id" = l."conteo_id"
        WHERE cc."bodega_id" = ${b}::uuid AND cc."estado" = 'APROBADO' GROUP BY l."producto_id"
      ),
      abiertos AS (
        SELECT DISTINCT l."producto_id"
        FROM "conteo_linea" l JOIN "conteo_ciclico" cc ON cc."id" = l."conteo_id"
        WHERE cc."bodega_id" = ${b}::uuid AND cc."estado" IN ('EN_CONTEO', 'EN_RECONTEO', 'PENDIENTE_APROBACION')
      )
      SELECT p."id", p."clasificacion_abc" AS "clase", c."tolerancia_conteo_pct" AS "tolerancia",
        (SELECT u."id" FROM "producto_ubicacion" pu JOIN "ubicacion" u ON u."id" = pu."ubicacion_id"
          WHERE pu."producto_id" = p."id" AND u."bodega_id" = ${b}::uuid AND u."estado" = 'ACTIVO'
          ORDER BY pu."es_primaria" DESC, u."codigo" LIMIT 1) AS "ubicacion_id",
        (ab."producto_id" IS NOT NULL) AS "en_otro"
      FROM "producto" p
      JOIN "categoria" c ON c."id" = p."categoria_id"
      LEFT JOIN "inventario_saldo" s ON s."producto_id" = p."id" AND s."bodega_id" = ${b}::uuid
      LEFT JOIN ultimo ul ON ul."producto_id" = p."id"
      LEFT JOIN abiertos ab ON ab."producto_id" = p."id"
      WHERE ${Prisma.join(condiciones, ' AND ')}
      ORDER BY ul."en" ASC NULLS FIRST, CASE coalesce(p."clasificacion_abc"::text, 'C') WHEN 'A' THEN 0 WHEN 'B' THEN 1 ELSE 2 END, p."sku"
      LIMIT 5000`;
    return filas.map((x) => ({ productoId: x.id, clase: x.clase, ubicacionId: x.ubicacion_id, tolerancia: x.tolerancia.toString(), enOtroConteo: x.en_otro }));
  }

  async crear(d: ConteoPersistible): Promise<{ id: string; numero: string }> {
    return this.prisma.cliente.$transaction(
      async (tx) => {
        const [{ n }] = (await tx.$queryRaw<{ n: bigint }[]>`SELECT nextval('conteo_numero_seq') AS n`) as [{ n: bigint }];
        const numero = `CC-${n.toString().padStart(6, '0')}`;
        const c = await tx.conteoCiclico.create({
          data: {
            numero,
            bodega_id: d.bodegaId,
            alcance: d.alcance as Prisma.InputJsonObject,
            es_urgente: d.urgente,
            estado: 'EN_CONTEO',
            creado_por_id: d.creadoPorId,
            corte_en: d.corte,
          },
          select: { id: true },
        });
        // El corte: saldo físico de cada producto leído en la misma transacción
        const saldos = await tx.inventarioSaldo.findMany({
          where: { bodega_id: d.bodegaId, producto_id: { in: d.lineas.map((l) => l.productoId) } },
          select: { producto_id: true, fisico: true },
        });
        const fisico = new Map(saldos.map((s) => [s.producto_id, s.fisico]));
        await tx.conteoLinea.createMany({
          data: d.lineas.map((l) => ({
            conteo_id: c.id,
            producto_id: l.productoId,
            ubicacion_id: l.ubicacionId,
            saldo_congelado: fisico.get(l.productoId) ?? 0,
            clase: l.clase,
            tolerancia_pct: l.tolerancia,
          })),
        });
        return { id: c.id, numero };
      },
      { timeout: 60_000, maxWait: 10_000 },
    );
  }

  async cabecera(id: string): Promise<CabeceraConteo | null> {
    const c = await this.prisma.cliente.conteoCiclico.findUnique({
      where: { id },
      select: {
        id: true,
        numero: true,
        estado: true,
        bodega_id: true,
        creado_por_id: true,
        es_urgente: true,
        bodega: { select: { sucursal_id: true } },
        conteo_lineas: { select: { conteo_1_por_id: true, conteo_2_por_id: true } },
      },
    });
    if (!c) return null;
    return {
      id: c.id,
      numero: c.numero,
      estado: c.estado as EstadoConteo,
      bodegaId: c.bodega_id,
      sucursalId: c.bodega.sucursal_id,
      creadoPorId: c.creado_por_id,
      urgente: c.es_urgente,
      contadoresIds: [...new Set(c.conteo_lineas.flatMap((l) => [l.conteo_1_por_id, l.conteo_2_por_id]).filter((x): x is string => x !== null))],
    };
  }

  async linea(conteoId: string, lineaId: string): Promise<LineaParaRegistrar | null> {
    const l = await this.prisma.cliente.conteoLinea.findFirst({
      where: { id: lineaId, conteo_id: conteoId },
      select: {
        id: true,
        producto_id: true,
        requiere_reconteo: true,
        conteo_1_por_id: true,
        conteo_2_por_id: true,
        producto: { select: { sku: true, controla_serie: true, unidad_base: { select: { decimales: true } } } },
      },
    });
    return l
      ? {
          id: l.id,
          productoId: l.producto_id,
          sku: l.producto.sku,
          decimales: l.producto.unidad_base.decimales,
          controlaSerie: l.producto.controla_serie,
          requiereReconteo: l.requiere_reconteo,
          conteo1PorId: l.conteo_1_por_id,
          conteo2PorId: l.conteo_2_por_id,
        }
      : null;
  }

  async seriesConocidas(productoId: string, numeros: readonly string[]): Promise<Map<string, SerieConocida>> {
    const s = await this.prisma.cliente.serie.findMany({ where: { producto_id: productoId, numero: { in: [...numeros] } }, select: { numero: true, estado: true, bodega_id: true } });
    return new Map(s.map((x) => [x.numero, { numero: x.numero, estado: x.estado, bodegaId: x.bodega_id }]));
  }

  /**
   * El teórico de la línea es el saldo físico de este instante: el congelado al corte más todo
   * lo que se movió desde entonces. Así la ferretería sigue vendiendo mientras se cuenta.
   */
  async registrar(conteoId: string, lineaId: string, ronda: 1 | 2, usuarioId: string, cantidadBase: string, series: readonly string[], ahora: Date) {
    return enTransaccion(this.prisma, async (tx) => {
      await bloquear(tx, conteoId, [ronda === 1 ? 'EN_CONTEO' : 'EN_RECONTEO'], 'SHARE');
      const [l] = await tx.$queryRaw<{ producto_id: string; bodega_id: string; controla_serie: boolean; por: string | null }[]>`
        SELECT l."producto_id", cc."bodega_id", p."controla_serie",
          CASE WHEN ${ronda}::int = 1 THEN l."conteo_1_por_id" ELSE l."conteo_2_por_id" END AS "por"
        FROM "conteo_linea" l JOIN "conteo_ciclico" cc ON cc."id" = l."conteo_id" JOIN "producto" p ON p."id" = l."producto_id"
        WHERE l."id" = ${lineaId}::uuid FOR UPDATE OF l`;
      if (!l) throw new RechazoTransaccion({ codigo: 'NO_ENCONTRADO', mensaje: 'La línea no pertenece al conteo' });
      if (l.por && l.por !== usuarioId) throw new RechazoTransaccion({ codigo: 'DUPLICADO', mensaje: 'Otra persona ya contó este producto en esta ronda' });
      const saldo = await tx.inventarioSaldo.findUnique({ where: { producto_id_bodega_id: { producto_id: l.producto_id, bodega_id: l.bodega_id } }, select: { fisico: true } });
      const teoricas = l.controla_serie
        ? (await tx.serie.findMany({ where: { producto_id: l.producto_id, bodega_id: l.bodega_id, estado: 'EN_STOCK' }, select: { numero: true }, orderBy: { numero: 'asc' } })).map(
            (s) => s.numero,
          )
        : [];
      const datos =
        ronda === 1
          ? { conteo_1: cantidadBase, conteo_1_por_id: usuarioId, conteo_1_en: ahora, teorico_1: saldo?.fisico ?? 0, series_1: [...series], series_teoricas_1: teoricas }
          : { conteo_2: cantidadBase, conteo_2_por_id: usuarioId, conteo_2_en: ahora, teorico_2: saldo?.fisico ?? 0, series_2: [...series], series_teoricas_2: teoricas };
      await tx.conteoLinea.update({ where: { id: lineaId }, data: datos });
    });
  }

  async productoAgregable(productoId: string) {
    const p = await this.prisma.cliente.producto.findUnique({ where: { id: productoId }, select: { sku: true, estado: true, es_kit: true } });
    return p ? { sku: p.sku, activo: p.estado === 'ACTIVO', esKit: p.es_kit } : null;
  }

  async agregarLinea(conteoId: string, productoId: string) {
    return enTransaccion(this.prisma, async (tx) => {
      await bloquear(tx, conteoId, ['EN_CONTEO'], 'SHARE');
      const [f] = await tx.$queryRaw<{ bodega_id: string; corte_en: Date; clase: ClaseAbc | null; tolerancia: Prisma.Decimal; ubicacion_id: string | null; congelado: Prisma.Decimal }[]>`
        SELECT cc."bodega_id", cc."corte_en", p."clasificacion_abc" AS "clase", c."tolerancia_conteo_pct" AS "tolerancia",
          (SELECT u."id" FROM "producto_ubicacion" pu JOIN "ubicacion" u ON u."id" = pu."ubicacion_id"
            WHERE pu."producto_id" = p."id" AND u."bodega_id" = cc."bodega_id" AND u."estado" = 'ACTIVO'
            ORDER BY pu."es_primaria" DESC, u."codigo" LIMIT 1) AS "ubicacion_id",
          greatest(0, coalesce((SELECT s."fisico" FROM "inventario_saldo" s WHERE s."producto_id" = p."id" AND s."bodega_id" = cc."bodega_id"), 0)
            - coalesce((SELECT sum(CASE WHEN k."naturaleza" = 'ENTRADA' THEN k."cantidad" ELSE -k."cantidad" END) FROM "kardex_movimiento" k
                WHERE k."producto_id" = p."id" AND k."bodega_id" = cc."bodega_id" AND k."creado_en" > cc."corte_en"), 0)) AS "congelado"
        FROM "conteo_ciclico" cc, "producto" p JOIN "categoria" c ON c."id" = p."categoria_id"
        WHERE cc."id" = ${conteoId}::uuid AND p."id" = ${productoId}::uuid`;
      if (!f) throw new RechazoTransaccion({ codigo: 'NO_ENCONTRADO', mensaje: 'El producto no existe' });
      const existe = await tx.conteoLinea.findFirst({ where: { conteo_id: conteoId, producto_id: productoId }, select: { id: true } });
      if (existe) return { lineaId: existe.id };
      const l = await tx.conteoLinea.create({
        data: {
          conteo_id: conteoId,
          producto_id: productoId,
          ubicacion_id: f.ubicacion_id,
          saldo_congelado: f.congelado,
          clase: f.clase,
          tolerancia_pct: f.tolerancia,
          agregada: true,
        },
        select: { id: true },
      });
      return { lineaId: l.id };
    });
  }

  async lineasEvaluables(conteoId: string): Promise<LineaEvaluable[]> {
    const lineas = await this.prisma.cliente.conteoLinea.findMany({
      where: { conteo_id: conteoId },
      include: { producto: { select: { sku: true, controla_serie: true } } },
      orderBy: { id: 'asc' },
    });
    return lineas.map((l) => ({
      id: l.id,
      sku: l.producto.sku,
      controlaSerie: l.producto.controla_serie,
      tolerancia: l.tolerancia_pct.toString(),
      requiereReconteo: l.requiere_reconteo,
      conteo1: texto(l.conteo_1),
      teorico1: texto(l.teorico_1),
      series1: l.series_1,
      seriesTeoricas1: l.series_teoricas_1,
      conteo2: texto(l.conteo_2),
      teorico2: texto(l.teorico_2),
      series2: l.series_2,
      seriesTeoricas2: l.series_teoricas_2,
    }));
  }

  async aplicarEvaluacion(conteoId: string, desde: 'EN_CONTEO' | 'EN_RECONTEO', hacia: 'EN_RECONTEO' | 'PENDIENTE_APROBACION', evaluaciones: readonly Evaluacion[], usuarioId: string) {
    return enTransaccion(this.prisma, async (tx) => {
      await bloquear(tx, conteoId, [desde], 'UPDATE');
      for (const e of evaluaciones) {
        await tx.conteoLinea.update({
          where: { id: e.lineaId },
          data: {
            requiere_reconteo: e.requiereReconteo,
            diferencia_final: e.diferenciaFinal,
            exacta: e.exacta,
            series_faltantes: e.seriesFaltantes,
            series_sobrantes: e.seriesSobrantes,
          },
        });
      }
      await tx.conteoCiclico.update({
        where: { id: conteoId },
        data: { estado: hacia, ...(hacia === 'PENDIENTE_APROBACION' ? { terminado_por_id: usuarioId } : {}) },
      });
    });
  }

  async lineasConDiferencia(conteoId: string): Promise<LineaConDiferencia[]> {
    const lineas = await this.prisma.cliente.conteoLinea.findMany({
      where: { conteo_id: conteoId, diferencia_final: { not: null } },
      include: { producto: { select: { sku: true, controla_serie: true, cpp: true } } },
      orderBy: { id: 'asc' },
    });
    return lineas.map((l) => ({
      id: l.id,
      productoId: l.producto_id,
      sku: l.producto.sku,
      controlaSerie: l.producto.controla_serie,
      diferencia: (l.diferencia_final as Prisma.Decimal).toString(),
      seriesFaltantes: l.series_faltantes,
      seriesSobrantes: l.series_sobrantes,
      cpp: l.producto.cpp.toString(),
    }));
  }

  async aprobar(d: AprobacionPersistible) {
    return enTransaccion(this.prisma, async (tx) => {
      await bloquear(tx, d.conteoId, ['PENDIENTE_APROBACION'], 'UPDATE');
      const ajustes: { id: string; numero: string }[] = [];
      const costoLinea = new Map<string, string>();

      for (const [motivo, lineas] of d.grupos) {
        const [{ n }] = (await tx.$queryRaw<{ n: bigint }[]>`SELECT nextval('ajuste_numero_seq') AS n`) as [{ n: bigint }];
        const numero = `AJ-${n.toString().padStart(6, '0')}`;
        const a = await tx.ajusteInventario.create({
          data: {
            numero,
            bodega_id: d.bodegaId,
            conteo_id: d.conteoId,
            motivo,
            justificacion: `Conteo ${d.numero}: ${d.justificacion}`,
            solicitado_por_id: d.solicitanteId,
            fecha_contable: new Date(`${d.fechaContable}T00:00:00Z`),
          },
          select: { id: true },
        });
        const creadas = [];
        for (const l of lineas) {
          creadas.push(
            await tx.ajusteLinea.create({
              data: { ajuste_id: a.id, producto_id: l.productoId, cantidad_base: l.cantidadBase, costo_unitario: l.costoUnitario ?? null, series: [...l.series] },
              select: { id: true },
            }),
          );
        }
        const movimientos: MovimientoPlaneado[] = lineas.map((l) => {
          const naturaleza = dec(l.cantidadBase).gt(0) ? ('ENTRADA' as const) : ('SALIDA' as const);
          return {
            productoId: l.productoId,
            bodegaId: d.bodegaId,
            tipo: tipoKardexAjuste(motivo, naturaleza),
            naturaleza,
            cantidad: dec(l.cantidadBase).abs().toString(),
            ...(l.costoUnitario === undefined ? {} : { costoUnitario: l.costoUnitario }),
          };
        });
        const documento = { tipo: 'AJUSTE' as const, id: a.id, numero, usuarioId: d.aprobadorId, terminalId: d.terminalId, fechaContable: d.fechaContable };
        const resultados = await registrarMovimientos(tx, documento, movimientos);
        for (const [i, l] of lineas.entries()) {
          const costo = resultados[i]?.costoUnitario as string;
          await tx.ajusteLinea.update({ where: { id: creadas[i]?.id as string }, data: { costo_unitario: costo } });
          if (!costoLinea.has(l.conteoLineaId)) costoLinea.set(l.conteoLineaId, costo);
          const entra = dec(l.cantidadBase).gt(0);
          for (const numeroSerie of l.series) {
            await this.moverSerie(tx, l.productoId, numeroSerie, estadoSerieTrasAjuste(entra), entra ? d.bodegaId : null, d.bodegaId, documento);
          }
        }
        await tx.ajusteInventario.update({ where: { id: a.id }, data: { estado: 'APROBADO', aprobado_por_id: d.aprobadorId, aprobado_en: d.ahora } });
        ajustes.push({ id: a.id, numero });
      }

      for (const [lineaId, motivo] of d.motivos) {
        if (motivo === null) continue;
        await tx.conteoLinea.update({ where: { id: lineaId }, data: { motivo, costo_unitario: costoLinea.get(lineaId) ?? null } });
      }
      await tx.conteoCiclico.update({
        where: { id: d.conteoId },
        data: { estado: 'APROBADO', aprobado_por_id: d.aprobadorId, aprobado_en: d.ahora, justificacion: d.justificacion },
      });
      // CB-02 · El conteo urgente aclara el stock fantasma: el producto vuelve a venderse
      if (d.urgente) {
        await tx.$executeRaw`
          UPDATE "inventario_saldo" SET "bloqueado_venta" = false, "motivo_bloqueo" = NULL, "actualizado_en" = now()
          WHERE "bodega_id" = ${d.bodegaId}::uuid AND "bloqueado_venta"
            AND "producto_id" IN (SELECT "producto_id" FROM "conteo_linea" WHERE "conteo_id" = ${d.conteoId}::uuid)`;
      }
      return { ajustes };
    });
  }

  private async moverSerie(
    tx: Transaccion,
    productoId: string,
    numero: string,
    estadoNuevo: 'EN_STOCK' | 'DADA_DE_BAJA',
    bodegaId: string | null,
    bodegaMovimiento: string,
    doc: { tipo: 'AJUSTE'; id: string; numero: string; usuarioId: string },
  ) {
    const previa = await tx.serie.findUnique({ where: { producto_id_numero: { producto_id: productoId, numero } }, select: { id: true, estado: true } });
    const serie = previa
      ? await tx.serie.update({ where: { id: previa.id }, data: { estado: estadoNuevo, bodega_id: bodegaId }, select: { id: true } })
      : await tx.serie.create({ data: { producto_id: productoId, numero, estado: estadoNuevo, bodega_id: bodegaId }, select: { id: true } });
    await tx.serieMovimiento.create({
      data: {
        serie_id: serie.id,
        estado_anterior: previa?.estado ?? null,
        estado_nuevo: estadoNuevo,
        bodega_id: bodegaMovimiento,
        documento_tipo: doc.tipo,
        documento_id: doc.id,
        documento_numero: doc.numero,
        usuario_id: doc.usuarioId,
      },
    });
  }

  async anular(conteoId: string, motivo: string): Promise<boolean> {
    const r = await this.prisma.cliente.conteoCiclico.updateMany({
      where: { id: conteoId, estado: { in: ABIERTOS } },
      data: { estado: 'ANULADO', observacion: motivo },
    });
    return r.count === 1;
  }

  async listar(
    f: Pick<FiltroConteos, 'estado' | 'bodegaId' | 'q'> & { aprobadoDesde?: Date; aprobadoHasta?: Date },
    sucursales: readonly string[] | null,
    limite: number,
  ): Promise<{ filas: FilaConteoResumen[]; hayMas: boolean }> {
    const condiciones: Prisma.Sql[] = [Prisma.sql`true`];
    if (f.estado === 'ABIERTOS') condiciones.push(Prisma.sql`cc."estado" IN ('EN_CONTEO', 'EN_RECONTEO', 'PENDIENTE_APROBACION')`);
    else if (f.estado) condiciones.push(Prisma.sql`cc."estado" = ${f.estado}::"EstadoConteo"`);
    if (f.bodegaId) condiciones.push(Prisma.sql`cc."bodega_id" = ${f.bodegaId}::uuid`);
    if (sucursales) condiciones.push(Prisma.sql`b."sucursal_id" = ANY(${sucursales}::uuid[])`);
    if (f.aprobadoDesde) condiciones.push(Prisma.sql`cc."aprobado_en" >= ${f.aprobadoDesde}`);
    if (f.aprobadoHasta) condiciones.push(Prisma.sql`cc."aprobado_en" <= ${f.aprobadoHasta}`);
    if (f.q) {
      const q = `%${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      condiciones.push(Prisma.sql`(cc."numero" ILIKE ${q} OR EXISTS (
        SELECT 1 FROM "conteo_linea" lq JOIN "producto" pq ON pq."id" = lq."producto_id" WHERE lq."conteo_id" = cc."id" AND pq."sku" ILIKE ${q}))`);
    }
    const filas = await this.prisma.cliente.$queryRaw<FilaLista[]>`
      ${consultaLista(Prisma.join(condiciones, ' AND '))}
      ORDER BY cc."es_urgente" AND cc."estado" IN ('EN_CONTEO', 'EN_RECONTEO') DESC, cc."corte_en" DESC
      LIMIT ${limite + 1}`;
    return { filas: filas.slice(0, limite).map(aResumen), hayMas: filas.length > limite };
  }

  async detalle(id: string): Promise<FilaConteoDetalle | null> {
    const [lista, c] = await Promise.all([
      this.listarUno(id),
      this.prisma.cliente.conteoCiclico.findUnique({
        where: { id },
        select: {
          creado_por_id: true,
          justificacion: true,
          observacion: true,
          terminado_por: { select: { id: true, nombre_completo: true } },
          aprobado_por: { select: { id: true, nombre_completo: true } },
          ajuste_inventarios: { select: { id: true, numero: true, motivo: true }, orderBy: { numero: 'asc' } },
          conteo_lineas: {
            include: {
              producto: { select: { id: true, sku: true, nombre: true, cpp: true, controla_serie: true, unidad_base: { select: { codigo: true, decimales: true } } } },
              ubicacion: { select: { codigo: true } },
              conteo_1_por: { select: { id: true, nombre_completo: true } },
              conteo_2_por: { select: { id: true, nombre_completo: true } },
            },
          },
        },
      }),
    ]);
    if (!lista || !c) return null;
    const lineas: FilaLineaConteo[] = c.conteo_lineas
      .map((l) => ({
        id: l.id,
        producto: {
          id: l.producto.id,
          sku: l.producto.sku,
          nombre: l.producto.nombre,
          unidadBase: l.producto.unidad_base.codigo,
          decimales: l.producto.unidad_base.decimales,
          controlaSerie: l.producto.controla_serie,
        },
        cpp: l.producto.cpp.toString(),
        ubicacion: l.ubicacion?.codigo ?? null,
        clase: l.clase as ClaseAbc | null,
        agregada: l.agregada,
        requiereReconteo: l.requiere_reconteo,
        congelado: l.saldo_congelado.toString(),
        tolerancia: l.tolerancia_pct.toString(),
        conteo1: texto(l.conteo_1),
        conteo1Por: persona(l.conteo_1_por),
        teorico1: texto(l.teorico_1),
        series1: l.series_1,
        conteo2: texto(l.conteo_2),
        conteo2Por: persona(l.conteo_2_por),
        teorico2: texto(l.teorico_2),
        series2: l.series_2,
        diferencia: texto(l.diferencia_final),
        exacta: l.exacta,
        seriesFaltantes: l.series_faltantes,
        seriesSobrantes: l.series_sobrantes,
        motivo: l.motivo as MotivoDiferencia | null,
        costoUnitario: texto(l.costo_unitario),
      }))
      // Recorrido de la bodega: por ubicación y, sin ella, por SKU
      .sort((a, b) => (a.ubicacion ?? '~').localeCompare(b.ubicacion ?? '~') || a.producto.sku.localeCompare(b.producto.sku));
    return {
      cabecera: lista,
      creadoPorId: c.creado_por_id,
      terminadoPor: persona(c.terminado_por),
      aprobadoPor: persona(c.aprobado_por),
      justificacion: c.justificacion,
      observacion: c.observacion,
      lineas,
      ajustes: c.ajuste_inventarios.map((a) => ({ id: a.id, numero: a.numero, motivo: a.motivo as MotivoDiferencia })),
    };
  }

  private async listarUno(id: string): Promise<FilaConteoResumen | null> {
    const filas = await this.prisma.cliente.$queryRaw<FilaLista[]>`${consultaLista(Prisma.sql`cc."id" = ${id}::uuid`)}`;
    return filas[0] ? aResumen(filas[0]) : null;
  }

  async resumen(sucursales: readonly string[] | null): Promise<ResumenConteos> {
    const alcance = sucursales ? Prisma.sql`AND b."sucursal_id" = ANY(${sucursales}::uuid[])` : Prisma.empty;
    const [r] = await this.prisma.cliente.$queryRaw<{ por_aprobar: bigint; en_curso: bigint; urgentes: bigint }[]>`
      SELECT count(*) FILTER (WHERE cc."estado" = 'PENDIENTE_APROBACION') AS "por_aprobar",
        count(*) FILTER (WHERE cc."estado" IN ('EN_CONTEO', 'EN_RECONTEO')) AS "en_curso",
        count(*) FILTER (WHERE cc."es_urgente" AND cc."estado" IN ('EN_CONTEO', 'EN_RECONTEO', 'PENDIENTE_APROBACION')) AS "urgentes"
      FROM "conteo_ciclico" cc JOIN "bodega" b ON b."id" = cc."bodega_id"
      WHERE cc."estado" IN ('EN_CONTEO', 'EN_RECONTEO', 'PENDIENTE_APROBACION') ${alcance}`;
    return { porAprobar: Number(r?.por_aprobar ?? 0), enCurso: Number(r?.en_curso ?? 0), urgentes: Number(r?.urgentes ?? 0) };
  }

  async exactitudPorClase(f: { bodegaId?: string | undefined; desde: Date; hasta: Date }, sucursales: readonly string[] | null): Promise<ExactitudPorClase[]> {
    const condiciones: Prisma.Sql[] = [Prisma.sql`cc."estado" = 'APROBADO'`, Prisma.sql`cc."aprobado_en" BETWEEN ${f.desde} AND ${f.hasta}`, Prisma.sql`l."exacta" IS NOT NULL`];
    if (f.bodegaId) condiciones.push(Prisma.sql`cc."bodega_id" = ${f.bodegaId}::uuid`);
    if (sucursales) condiciones.push(Prisma.sql`b."sucursal_id" = ANY(${sucursales}::uuid[])`);
    const filas = await this.prisma.cliente.$queryRaw<{ clase: string; lineas: bigint; exactas: bigint; sobrantes: Prisma.Decimal | null; faltantes: Prisma.Decimal | null }[]>`
      SELECT coalesce(l."clase"::text, 'SIN_CLASE') AS "clase", count(*) AS "lineas", count(*) FILTER (WHERE l."exacta") AS "exactas",
        round(sum(CASE WHEN l."diferencia_final" > 0 THEN l."diferencia_final" * coalesce(l."costo_unitario", 0) ELSE 0 END), 2) AS "sobrantes",
        round(sum(CASE WHEN l."diferencia_final" < 0 THEN -l."diferencia_final" * coalesce(l."costo_unitario", 0) ELSE 0 END), 2) AS "faltantes"
      FROM "conteo_linea" l JOIN "conteo_ciclico" cc ON cc."id" = l."conteo_id" JOIN "bodega" b ON b."id" = cc."bodega_id"
      WHERE ${Prisma.join(condiciones, ' AND ')}
      GROUP BY 1 ORDER BY 1`;
    return filas.map((x) => ({
      clase: x.clase as ExactitudPorClase['clase'],
      lineas: Number(x.lineas),
      exactas: Number(x.exactas),
      sobrantes: (x.sobrantes ?? new Prisma.Decimal(0)).toFixed(2),
      faltantes: (x.faltantes ?? new Prisma.Decimal(0)).toFixed(2),
    }));
  }

  async valoresAbc(desde: Date) {
    const c = this.prisma.cliente;
    const ventas = await c.$queryRaw<{ id: string; valor: Prisma.Decimal }[]>`
      SELECT p."id", coalesce(v."valor", 0) AS "valor"
      FROM "producto" p
      LEFT JOIN (SELECT "producto_id", sum("costo_total") AS "valor" FROM "kardex_movimiento"
                 WHERE "tipo" = 'SALIDA_VENTA' AND "creado_en" >= ${desde} GROUP BY 1) v ON v."producto_id" = p."id"
      WHERE p."estado" = 'ACTIVO' AND NOT p."es_kit"`;
    if (ventas.some((v) => v.valor.gt(0))) return { base: 'VENTAS' as const, items: ventas.map((v) => ({ productoId: v.id, valor: v.valor.toString() })) };
    const inventario = await c.$queryRaw<{ id: string; valor: Prisma.Decimal }[]>`
      SELECT p."id", coalesce(sum(s."fisico"), 0) * p."cpp" AS "valor"
      FROM "producto" p LEFT JOIN "inventario_saldo" s ON s."producto_id" = p."id"
      WHERE p."estado" = 'ACTIVO' AND NOT p."es_kit"
      GROUP BY p."id"`;
    return { base: 'INVENTARIO' as const, items: inventario.map((v) => ({ productoId: v.id, valor: v.valor.toString() })) };
  }

  async guardarAbc(clases: ReadonlyMap<string, ClaseAbc>): Promise<void> {
    const por = (c: ClaseAbc) => [...clases].filter(([, x]) => x === c).map(([id]) => id);
    await this.prisma.cliente.$transaction(async (tx) => {
      for (const c of ['A', 'B', 'C'] as const) {
        const ids = por(c);
        if (ids.length) {
          await tx.$executeRaw`UPDATE "producto" SET "clasificacion_abc" = ${c}::"ClasificacionAbc"
            WHERE "id" = ANY(${ids}::uuid[]) AND "clasificacion_abc" IS DISTINCT FROM ${c}::"ClasificacionAbc"`;
        }
      }
    });
  }
}