/**
 * Contratos de la toma física por conteos cíclicos ABC (RF-11, CB-02): corte con saldo
 * congelado, conteo ciego por línea desde el colector, reconteo automático fuera de
 * tolerancia, aprobación con motivo tipificado, exactitud del inventario (IRA) y ABC.
 */
import { z } from 'zod';
import { BodegaRef, CantidadNoNegativa, CostoUnitario, NumeroSerie } from './inventario';

export const MAX_LINEAS_CONTEO = 500;

export const ClaseAbc = z.enum(['A', 'B', 'C']);
export type ClaseAbc = z.infer<typeof ClaseAbc>;
export const NOMBRES_CLASE_ABC: Readonly<Record<ClaseAbc, string>> = {
  A: 'A · alto valor y rotación',
  B: 'B · intermedio',
  C: 'C · bajo valor',
};

export const EstadoConteo = z.enum(['EN_CONTEO', 'EN_RECONTEO', 'PENDIENTE_APROBACION', 'APROBADO', 'ANULADO']);
export type EstadoConteo = z.infer<typeof EstadoConteo>;
export const NOMBRES_ESTADO_CONTEO: Readonly<Record<EstadoConteo, string>> = {
  EN_CONTEO: 'En conteo',
  EN_RECONTEO: 'En reconteo',
  PENDIENTE_APROBACION: 'Por aprobar',
  APROBADO: 'Aprobado',
  ANULADO: 'Anulado',
};

/** Motivos tipificados de una diferencia (RF-11): los sobrantes solo se explican por error de digitación. */
export const MotivoDiferencia = z.enum(['MERMA', 'ROTURA', 'ROBO', 'ERROR_DIGITACION']);
export type MotivoDiferencia = z.infer<typeof MotivoDiferencia>;
export const NOMBRES_MOTIVO_DIFERENCIA: Readonly<Record<MotivoDiferencia, string>> = {
  MERMA: 'Merma',
  ROTURA: 'Rotura o avería',
  ROBO: 'Robo o pérdida',
  ERROR_DIGITACION: 'Error de digitación',
};

const ids = (max: number) => z.array(z.uuid()).max(max).default([]);

/** Qué entra al conteo. Sin filtros: todo lo que tiene saldo o ubicación en la bodega. */
export const AlcanceConteo = z
  .object({
    bodegaId: z.uuid({ error: 'Seleccione la bodega' }),
    clases: z.array(ClaseAbc).max(3).default([]),
    categoriaIds: ids(50),
    pasillos: z.array(z.string().trim().min(1).max(20)).max(50).default([]),
    productoIds: ids(200),
    /** Solo los productos a los que ya les toca según la frecuencia de su clase ABC. */
    soloVencidos: z.boolean().default(false),
    maxProductos: z.coerce.number().int().min(1, 'Al menos 1 producto').max(MAX_LINEAS_CONTEO, `Máximo ${MAX_LINEAS_CONTEO} productos`).default(100),
    /** CB-02: conteo urgente de productos puntuales (stock fantasma). */
    urgente: z.boolean().default(false),
  })
  .superRefine((a, ctx) => {
    if (a.urgente && a.productoIds.length === 0) ctx.addIssue({ code: 'custom', path: ['productoIds'], message: 'Un conteo urgente indica los productos a contar' });
  });
export type AlcanceConteo = z.input<typeof AlcanceConteo>;
export type AlcanceConteoValidado = z.output<typeof AlcanceConteo>;

/** POST /inventario/conteos/vista-previa */
export const VistaPreviaConteo = z.object({
  productos: z.number(),
  porClase: z.object({ A: z.number(), B: z.number(), C: z.number() }),
  /** Productos que cumplen el alcance pero ya están en otro conteo abierto de la bodega. */
  enOtroConteo: z.number(),
  /** Cumplen el alcance pero no caben en el máximo: quedan para el siguiente conteo. */
  fueraDelMaximo: z.number(),
});
export type VistaPreviaConteo = z.infer<typeof VistaPreviaConteo>;

export const ConteoCreado = z.object({ id: z.uuid(), numero: z.string(), lineas: z.number(), enOtroConteo: z.number() });
export type ConteoCreado = z.infer<typeof ConteoCreado>;

/** PUT /inventario/conteos/:id/lineas/:lineaId · lo contado por el colector o la planilla. */
export const RegistroConteo = z.object({
  cantidadBase: CantidadNoNegativa,
  series: z.array(NumeroSerie).max(500).default([]),
});
export type RegistroConteo = z.input<typeof RegistroConteo>;
export type RegistroConteoValidado = z.output<typeof RegistroConteo>;

/** POST /inventario/conteos/:id/lineas · producto encontrado que no estaba en el conteo. */
export const LineaAgregada = z.object({ productoId: z.uuid({ error: 'Seleccione el producto' }) });
export type LineaAgregada = z.infer<typeof LineaAgregada>;
export const LineaConteoCreada = z.object({ lineaId: z.uuid() });
export type LineaConteoCreada = z.infer<typeof LineaConteoCreada>;

/** POST /inventario/conteos/:id/terminar */
export const RondaTerminada = z.object({
  estado: EstadoConteo,
  /** Productos que pasan a reconteo por superar la tolerancia. */
  aReconteo: z.number(),
});
export type RondaTerminada = z.infer<typeof RondaTerminada>;

/** POST /inventario/conteos/:id/aprobar */
export const AprobacionConteo = z.object({
  justificacion: z.string().trim().min(10, 'Explique las diferencias (mínimo 10 caracteres)').max(500, 'Máximo 500 caracteres'),
  motivos: z.array(z.object({ lineaId: z.uuid(), motivo: MotivoDiferencia })).max(MAX_LINEAS_CONTEO).default([]),
  /** Costo de los sobrantes de productos que aún no tienen costo promedio. */
  costos: z.array(z.object({ productoId: z.uuid(), costoUnitario: CostoUnitario })).max(MAX_LINEAS_CONTEO).default([]),
});
export type AprobacionConteo = z.input<typeof AprobacionConteo>;
export type AprobacionConteoValidada = z.output<typeof AprobacionConteo>;

export const AnulacionConteo = z.object({
  motivo: z.string().trim().min(10, 'Indique el motivo (mínimo 10 caracteres)').max(280, 'Máximo 280 caracteres'),
});
export type AnulacionConteo = z.infer<typeof AnulacionConteo>;

export const FiltroConteos = z.object({
  estado: z.union([EstadoConteo, z.literal('ABIERTOS')]).optional(),
  bodegaId: z.uuid().optional(),
  q: z.string().trim().max(60).optional(),
});
export type FiltroConteos = z.input<typeof FiltroConteos>;

const PersonaRef = z.object({ id: z.uuid(), nombre: z.string() });
const BodegaConteo = BodegaRef.extend({ sucursal: z.string() });

export const ConteoResumen = z.object({
  id: z.uuid(),
  numero: z.string(),
  bodega: BodegaConteo,
  estado: EstadoConteo,
  urgente: z.boolean(),
  /** Descripción legible del alcance: «Clase A · Pasillo P03». */
  alcance: z.string(),
  lineas: z.number(),
  /** Líneas con conteo registrado en la ronda en curso. */
  contadas: z.number(),
  aReconteo: z.number(),
  creadoPor: PersonaRef,
  corteEn: z.string(),
  aprobadoEn: z.string().nullable(),
  /** % de líneas dentro de tolerancia (solo cuando hay conteo final). */
  ira: z.string().nullable(),
  /** Neto valorizado de las diferencias (solo con campo:ver_costos y sin vista ciega). */
  valorNeto: z.string().nullable().optional(),
});
export type ConteoResumen = z.infer<typeof ConteoResumen>;

/** GET /inventario/conteos */
export const ListaConteos = z.object({ elementos: z.array(ConteoResumen), hayMas: z.boolean() });
export type ListaConteos = z.infer<typeof ListaConteos>;

/**
 * Línea del conteo. Mientras se cuenta, quien no aprueba la ve «a ciegas»: sin saldo
 * congelado, teórico, diferencias, tolerancia ni costos, y sin el primer conteo de las
 * líneas que debe recontar.
 */
export const LineaConteoCiclico = z.object({
  id: z.uuid(),
  producto: z.object({
    id: z.uuid(),
    sku: z.string(),
    nombre: z.string(),
    unidadBase: z.string(),
    decimales: z.number(),
    controlaSerie: z.boolean(),
  }),
  ubicacion: z.string().nullable(),
  clase: ClaseAbc.nullable(),
  agregada: z.boolean(),
  requiereReconteo: z.boolean(),
  conteo1: z.string().nullable().optional(),
  conteo1Por: PersonaRef.nullable().optional(),
  series1: z.array(z.string()).optional(),
  conteo2: z.string().nullable(),
  conteo2Por: PersonaRef.nullable(),
  series2: z.array(z.string()),
  // — solo sin vista ciega —
  congelado: z.string().optional(),
  teorico1: z.string().nullable().optional(),
  teorico2: z.string().nullable().optional(),
  tolerancia: z.string().optional(),
  diferencia: z.string().nullable().optional(),
  exacta: z.boolean().nullable().optional(),
  seriesFaltantes: z.array(z.string()).optional(),
  seriesSobrantes: z.array(z.string()).optional(),
  motivo: MotivoDiferencia.nullable().optional(),
  // — además, solo con campo:ver_costos —
  costoUnitario: z.string().nullable().optional(),
  valorDiferencia: z.string().nullable().optional(),
});
export type LineaConteoCiclico = z.infer<typeof LineaConteoCiclico>;

export const CuentasAjuste = z.object({ inventario: z.string(), faltantes: z.string(), sobrantes: z.string() });
export type CuentasAjuste = z.infer<typeof CuentasAjuste>;

/** GET /inventario/conteos/:id */
export const ConteoDetalle = ConteoResumen.extend({
  ciega: z.boolean(),
  creadoPorId: z.uuid(),
  terminadoPor: PersonaRef.nullable(),
  aprobadoPor: PersonaRef.nullable(),
  /** Quienes registraron algún conteo: no pueden aprobar. */
  contadoresIds: z.array(z.uuid()),
  justificacion: z.string().nullable(),
  observacion: z.string().nullable(),
  lineasDetalle: z.array(LineaConteoCiclico),
  ajustes: z.array(z.object({ id: z.uuid(), numero: z.string(), motivo: MotivoDiferencia })),
  valorSobrantes: z.string().nullable().optional(),
  valorFaltantes: z.string().nullable().optional(),
  cuentas: CuentasAjuste,
});
export type ConteoDetalle = z.infer<typeof ConteoDetalle>;

/** GET /inventario/conteos/resumen · para la campana. */
export const ResumenConteos = z.object({ porAprobar: z.number(), enCurso: z.number(), urgentes: z.number() });
export type ResumenConteos = z.infer<typeof ResumenConteos>;

const Fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha AAAA-MM-DD');

export const FiltroInformeIra = z.object({
  bodegaId: z.uuid().optional(),
  desde: Fecha.optional(),
  hasta: Fecha.optional(),
});
export type FiltroInformeIra = z.input<typeof FiltroInformeIra>;

const Exactitud = z.object({ lineas: z.number(), exactas: z.number(), ira: z.string().nullable() });

/** GET /inventario/conteos/informe · exactitud del inventario (IRA) y valorización. */
export const InformeIra = Exactitud.extend({
  desde: z.string(),
  hasta: z.string(),
  conteos: z.number(),
  porClase: z.array(Exactitud.extend({ clase: z.union([ClaseAbc, z.literal('SIN_CLASE')]) })),
  valorSobrantes: z.string().optional(),
  valorFaltantes: z.string().optional(),
  valorNeto: z.string().optional(),
  filas: z.array(ConteoResumen),
});
export type InformeIra = z.infer<typeof InformeIra>;

/** POST /inventario/conteos/abc/recalcular */
export const ResultadoAbc = z.object({
  A: z.number(),
  B: z.number(),
  C: z.number(),
  /** VENTAS: costo de lo vendido en 90 días; INVENTARIO: valor del inventario (aún sin ventas). */
  base: z.enum(['VENTAS', 'INVENTARIO']),
});
export type ResultadoAbc = z.infer<typeof ResultadoAbc>;