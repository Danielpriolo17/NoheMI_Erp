/**
 * Contratos de traslados entre bodegas y sucursales (RF-10): despacho a la bodega virtual
 * En Tránsito, recepción por conteo en el destino y cuentas de investigación de faltantes.
 */
import { z } from 'zod';
import { CantidadNoNegativa, CantidadPositiva, NumeroSerie } from './inventario';

const opcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres`)
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .default(null);
export const MAX_LINEAS_TRASLADO = 200;

export const EstadoTraslado = z.enum(['EN_TRANSITO', 'RECIBIDO', 'RECIBIDO_CON_DIFERENCIA', 'ANULADO']);
export type EstadoTraslado = z.infer<typeof EstadoTraslado>;
export const NOMBRES_ESTADO_TRASLADO: Readonly<Record<EstadoTraslado, string>> = {
  EN_TRANSITO: 'En tránsito',
  RECIBIDO: 'Recibido',
  RECIBIDO_CON_DIFERENCIA: 'Recibido con faltantes',
  ANULADO: 'Anulado',
};

const unicos = <T extends { productoId: string }>(lineas: readonly T[], ctx: z.RefinementCtx) => {
  const vistos = new Set<string>();
  lineas.forEach((l, i) => {
    if (vistos.has(l.productoId)) ctx.addIssue({ code: 'custom', path: ['lineas', i, 'productoId'], message: 'Producto repetido: sume la cantidad en una sola línea' });
    vistos.add(l.productoId);
  });
};

export const LineaTrasladoEntrada = z.object({
  productoId: z.uuid({ error: 'Seleccione el producto' }),
  cantidadBase: CantidadPositiva,
  series: z.array(NumeroSerie).max(500).default([]),
});

export const NuevoTraslado = z
  .object({
    bodegaOrigenId: z.uuid({ error: 'Seleccione la bodega de origen' }),
    bodegaDestinoId: z.uuid({ error: 'Seleccione la bodega de destino' }),
    /** Usuario que responde por la mercancía en el camino (cuenta de investigación si falta algo). */
    responsableTransporteId: z.uuid({ error: 'Seleccione el responsable del transporte' }),
    transportador: opcional(120),
    vehiculoPlaca: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9-]{0,10}$/, 'Placa: letras, números y guion (máx. 10)')
      .transform((v) => (v === '' ? null : v))
      .nullable()
      .default(null),
    lineas: z.array(LineaTrasladoEntrada).min(1, 'Agregue al menos un producto').max(MAX_LINEAS_TRASLADO, `Máximo ${MAX_LINEAS_TRASLADO} productos`),
  })
  .superRefine((d, ctx) => {
    if (d.bodegaOrigenId === d.bodegaDestinoId) ctx.addIssue({ code: 'custom', path: ['bodegaDestinoId'], message: 'El destino debe ser distinto del origen' });
    unicos(d.lineas, ctx);
  });
export type NuevoTraslado = z.input<typeof NuevoTraslado>;
export type NuevoTrasladoValidado = z.output<typeof NuevoTraslado>;

export const TrasladoCreado = z.object({ id: z.uuid(), numero: z.string(), limiteConfirmacion: z.iso.datetime() });
export type TrasladoCreado = z.infer<typeof TrasladoCreado>;

/** Conteo ciego en el destino (unidad base). Lo no contado queda como faltante. */
export const ConteoTraslado = z
  .object({
    lineas: z
      .array(
        z.object({
          productoId: z.uuid(),
          recibidaBase: CantidadNoNegativa,
          series: z.array(NumeroSerie).max(500).default([]),
        }),
      )
      .max(MAX_LINEAS_TRASLADO),
  })
  .superRefine((d, ctx) => unicos(d.lineas, ctx));
export type ConteoTraslado = z.input<typeof ConteoTraslado>;
export type ConteoTrasladoValidado = z.output<typeof ConteoTraslado>;

/** Al receptor no se le revelan las cantidades enviadas: solo si hubo faltantes. */
export const TrasladoRecibido = z.object({ estado: z.enum(['RECIBIDO', 'RECIBIDO_CON_DIFERENCIA']), productosConFaltante: z.number() });
export type TrasladoRecibido = z.infer<typeof TrasladoRecibido>;

export const MotivoTraslado = z.object({ motivo: z.string().trim().min(10, 'Explique el motivo (mínimo 10 caracteres)').max(300) });

export const DecisionInvestigacion = z.enum(['ENCONTRADO', 'CARGO_RESPONSABLE']);
export type DecisionInvestigacion = z.infer<typeof DecisionInvestigacion>;
export const NOMBRES_DECISION_INVESTIGACION: Readonly<Record<DecisionInvestigacion, string>> = {
  ENCONTRADO: 'Mercancía encontrada: ingresa al destino',
  CARGO_RESPONSABLE: 'No apareció: se da de baja a cargo del responsable',
};
export const ResolucionInvestigacion = z.object({
  decision: DecisionInvestigacion,
  resolucion: z.string().trim().min(10, 'Explique la resolución (mínimo 10 caracteres)').max(500),
});
export type ResolucionInvestigacion = z.input<typeof ResolucionInvestigacion>;

export const FiltroTraslados = z.object({
  q: z.string().trim().max(100).optional(),
  estado: z.union([EstadoTraslado, z.literal('VENCIDOS')]).optional(),
  bodegaId: z.uuid().optional(),
});

const BodegaTraslado = z.object({ id: z.uuid(), codigo: z.string(), nombre: z.string(), sucursal: z.string() });

export const TrasladoResumen = z.object({
  id: z.uuid(),
  numero: z.string(),
  estado: EstadoTraslado,
  origen: BodegaTraslado,
  destino: BodegaTraslado,
  despachadoPor: z.string(),
  responsableTransporte: z.string(),
  recibidoPor: z.string().nullable(),
  despachadoEn: z.iso.datetime(),
  limiteConfirmacion: z.iso.datetime(),
  recibidoEn: z.iso.datetime().nullable(),
  /** En tránsito más allá del límite parametrizado. */
  vencido: z.boolean(),
  lineas: z.number(),
  /** Cuentas de investigación abiertas por faltantes. */
  investigacionesPendientes: z.number(),
  /** Valor al costo del despacho. Se omite sin campo:ver_costos. */
  valor: z.string().optional(),
});
export type TrasladoResumen = z.infer<typeof TrasladoResumen>;

export const ListaTraslados = z.object({ elementos: z.array(TrasladoResumen), hayMas: z.boolean() });
export type ListaTraslados = z.infer<typeof ListaTraslados>;

export const LineaTraslado = z.object({
  id: z.uuid(),
  producto: z.object({ id: z.uuid(), sku: z.string(), nombre: z.string(), unidadBase: z.string(), decimales: z.number(), controlaSerie: z.boolean() }),
  /** Se omiten al receptor mientras el traslado está en tránsito (conteo ciego). */
  enviadaBase: z.string().optional(),
  seriesEnviadas: z.array(z.string()).optional(),
  recibidaBase: z.string().nullable(),
  seriesRecibidas: z.array(z.string()),
  /** CPP al despachar. Se omite sin campo:ver_costos. */
  costoUnitario: z.string().optional(),
});
export type LineaTraslado = z.infer<typeof LineaTraslado>;

export const CuentaInvestigacion = z.object({
  id: z.uuid(),
  traslado: z.object({ id: z.uuid(), numero: z.string() }),
  producto: z.object({ id: z.uuid(), sku: z.string(), nombre: z.string(), unidadBase: z.string() }),
  responsable: z.object({ id: z.uuid(), nombre: z.string() }),
  cantidadBase: z.string(),
  series: z.array(z.string()),
  /** Se omite sin campo:ver_costos. */
  valor: z.string().optional(),
  estado: z.enum(['PENDIENTE', 'APROBADO', 'RECHAZADO', 'ANULADO']),
  /** APROBADO = cargo al responsable; RECHAZADO = mercancía encontrada. */
  resolucion: z.string().nullable(),
  resueltaPor: z.string().nullable(),
  resueltaEn: z.iso.datetime().nullable(),
  creadoEn: z.iso.datetime(),
});
export type CuentaInvestigacion = z.infer<typeof CuentaInvestigacion>;

export const TrasladoDetalle = TrasladoResumen.extend({
  /** Conteo ciego: el usuario recibirá este traslado y no debe ver lo enviado. */
  ciega: z.boolean(),
  despachadoPorId: z.uuid(),
  responsableTransporteId: z.uuid(),
  recibidoPorId: z.uuid().nullable(),
  transportador: z.string().nullable(),
  vehiculoPlaca: z.string().nullable(),
  observacion: z.string().nullable(),
  fechaContable: z.string(),
  lineasDetalle: z.array(LineaTraslado),
  investigacion: z.array(CuentaInvestigacion),
});
export type TrasladoDetalle = z.infer<typeof TrasladoDetalle>;

export const ResponsableTransporte = z.object({ id: z.uuid(), nombre: z.string(), rol: z.string() });
export const ResponsablesTransporte = z.array(ResponsableTransporte);
export const FiltroResponsables = z.object({ q: z.string().trim().max(60).optional() });
export type ResponsableTransporte = z.infer<typeof ResponsableTransporte>;

/** Campana del header: traslados vencidos sin confirmar y faltantes por resolver. */
export const ResumenTraslados = z.object({ vencidos: z.number(), enTransito: z.number(), investigacionesPendientes: z.number() });
export type ResumenTraslados = z.infer<typeof ResumenTraslados>;

export const FiltroInvestigaciones = z.object({ estado: z.enum(['PENDIENTE', 'RESUELTAS', 'TODAS']).default('PENDIENTE') });
export const ListaInvestigaciones = z.object({ elementos: z.array(CuentaInvestigacion), hayMas: z.boolean() });
export type ListaInvestigaciones = z.infer<typeof ListaInvestigaciones>;