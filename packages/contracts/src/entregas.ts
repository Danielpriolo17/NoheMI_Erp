/**
 * Contratos de entregas (RF-15, CB-02, CB-07): alistamiento en bodega, comprobante de salida con
 * QR de un solo uso, validación en portería, estado de cuenta del material en custodia, vales de
 * retiro parcial y conciliación entre inventario físico, disponible y custodia.
 */
import { z } from 'zod';

const Cantidad = z
  .string()
  .trim()
  .regex(/^\d{1,10}(\.\d{1,4})?$/, 'Cantidad con hasta 4 decimales (use punto)');
const TextoOpcional = z
  .string()
  .trim()
  .max(250, 'Máximo 250 caracteres')
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .default(null);
const Ref = z.object({ id: z.uuid(), nombre: z.string() });

// — Alistamiento —

export const EstadoAlistamiento = z.enum(['PENDIENTE', 'EN_ALISTAMIENTO', 'ALISTADA', 'CON_FALTANTE', 'ANULADA']);
export type EstadoAlistamiento = z.infer<typeof EstadoAlistamiento>;

export const FiltroAlistamiento = z.object({
  estado: z.union([z.literal('ABIERTAS'), z.literal('TERMINADAS'), EstadoAlistamiento]).default('ABIERTAS'),
  bodegaId: z.uuid().optional(),
  /** Orden, factura o cliente. */
  q: z.string().trim().max(80).optional(),
});
export type FiltroAlistamiento = z.input<typeof FiltroAlistamiento>;
export type FiltroAlistamientoValidado = z.output<typeof FiltroAlistamiento>;

export const OrdenAlistamientoResumen = z.object({
  id: z.uuid(),
  numero: z.string(),
  estado: EstadoAlistamiento,
  /** VENTA: la generó el cobro; VALE: un retiro parcial desde custodia. */
  origen: z.enum(['VENTA', 'VALE']),
  modalidad: z.enum(['INMEDIATA', 'DOMICILIO', 'PARCIAL']),
  bodega: Ref,
  factura: z.object({ id: z.uuid(), documento: z.string() }),
  cliente: z.string(),
  vale: z.string().nullable(),
  lineas: z.number().int(),
  asignadoA: z.string().nullable(),
  creadoEn: z.iso.datetime(),
  iniciadoEn: z.iso.datetime().nullable(),
  finalizadoEn: z.iso.datetime().nullable(),
});
export type OrdenAlistamientoResumen = z.infer<typeof OrdenAlistamientoResumen>;

export const ListaAlistamiento = z.object({ elementos: z.array(OrdenAlistamientoResumen), total: z.number().int() });
export type ListaAlistamiento = z.infer<typeof ListaAlistamiento>;

export const LineaAlistamiento = z.object({
  id: z.uuid(),
  sku: z.string(),
  nombre: z.string(),
  unidad: z.string(),
  ubicacion: z.string().nullable(),
  cantidadBase: z.string(),
  alistadaBase: z.string(),
  faltanteBase: z.string(),
});
export type LineaAlistamiento = z.infer<typeof LineaAlistamiento>;

export const OrdenAlistamientoDetalle = OrdenAlistamientoResumen.extend({
  lineasDetalle: z.array(LineaAlistamiento),
  observaciones: z.string().nullable(),
  salida: z.object({ id: z.uuid(), numero: z.string(), estado: z.string() }).nullable(),
  permisos: z.object({ tomar: z.boolean(), finalizar: z.boolean() }),
});
export type OrdenAlistamientoDetalle = z.infer<typeof OrdenAlistamientoDetalle>;

/** POST /entregas/alistamiento/:id/finalizar — lo que el bodeguero encontró y entregó a la zona de despacho. */
export const FinalizacionAlistamiento = z.object({
  lineas: z.array(z.object({ lineaId: z.uuid(), alistada: Cantidad })).min(1).max(200),
  observaciones: TextoOpcional,
});
export type FinalizacionAlistamiento = z.input<typeof FinalizacionAlistamiento>;
export type FinalizacionAlistamientoValidada = z.output<typeof FinalizacionAlistamiento>;

export const AlistamientoFinalizado = z.object({
  estado: z.enum(['ALISTADA', 'CON_FALTANTE']),
  /** Orden de salida (no la hay si no se alistó nada). En un retiro lleva QR para portería. */
  salida: z.object({ id: z.uuid(), numero: z.string() }).nullable(),
  /** CB-02: los SKU con faltante quedan bloqueados para la venta y con conteo urgente. */
  faltantes: z.array(z.object({ sku: z.string(), faltante: z.string() })),
  conteo: z.string().nullable(),
  /** Domicilio: la entrega queda lista para que logística la cargue en una ruta (RF-16). */
  esperaDespacho: z.boolean(),
});
export type AlistamientoFinalizado = z.infer<typeof AlistamientoFinalizado>;

// — Salida y portería —

export const EstadoOrdenSalida = z.enum(['PENDIENTE_ALISTAMIENTO', 'EN_ALISTAMIENTO', 'CARGADO', 'EN_RUTA', 'ENTREGADO', 'ENTREGA_PARCIAL', 'RECHAZADO', 'ANULADO']);
export type EstadoOrdenSalida = z.infer<typeof EstadoOrdenSalida>;

export const OrdenSalidaVista = z.object({
  id: z.uuid(),
  numero: z.string(),
  tipo: z.enum(['RETIRO_INMEDIATO', 'DOMICILIO', 'RETIRO_PARCIAL']),
  estado: EstadoOrdenSalida,
  factura: z.object({ id: z.uuid(), documento: z.string(), fechaEmision: z.iso.datetime() }),
  cliente: z.object({ razonSocial: z.string(), identificacion: z.string() }),
  bodega: z.string(),
  alistamiento: z.string().nullable(),
  vale: z.object({ numero: z.string(), persona: z.string(), identificacion: z.string() }).nullable(),
  lineas: z.array(z.object({ sku: z.string(), nombre: z.string(), unidad: z.string(), cantidadBase: z.string() })),
  porteria: z.object({ en: z.iso.datetime(), por: z.string() }).nullable(),
  /** Domicilio: la planilla con la que sale, para que portería verifique el vehículo (RF-16). */
  ruta: z
    .object({ id: z.uuid(), numero: z.string(), estado: z.string(), placa: z.string(), conductor: z.string(), entregas: z.number().int(), validadas: z.number().int() })
    .nullable(),
});
export type OrdenSalidaVista = z.infer<typeof OrdenSalidaVista>;

/** GET /entregas/salidas/:id/comprobante — comprobante que lleva el cliente; el QR solo mientras no ha salido. */
export const ComprobanteSalida = OrdenSalidaVista.extend({
  qr: z.string().nullable(),
  /** El mismo contenido del QR, por si el lector no puede leerlo y hay que digitarlo. */
  codigo: z.string().nullable(),
});
export type ComprobanteSalida = z.infer<typeof ComprobanteSalida>;

/** Lo que entrega el lector de portería: OS000123-XXXXXXXXXXXXXXXX. */
export const CodigoSalida = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^OS\d{6,}-[A-Z2-7]{16}$/, 'Código de salida no válido');

export const ConsultaPorteria = z.object({ codigo: CodigoSalida });
export type ConsultaPorteria = z.infer<typeof ConsultaPorteria>;

export const VistaPorteria = z.object({
  salida: OrdenSalidaVista,
  puedeAutorizar: z.boolean(),
  /** Por qué no puede salir (ya salió, no está lista, es un domicilio…). */
  motivo: z.string().nullable(),
});
export type VistaPorteria = z.infer<typeof VistaPorteria>;

export const SalidaAutorizada = z.object({
  numero: z.string(),
  entregadoEn: z.iso.datetime(),
  /** Domicilio: cuántas entregas de la ruta ya pasaron; con todas, la ruta queda en camino. */
  ruta: z.object({ numero: z.string(), entregas: z.number().int(), validadas: z.number().int(), enRuta: z.boolean() }).nullable(),
});
export type SalidaAutorizada = z.infer<typeof SalidaAutorizada>;

// — Custodia y vales —

export const LineaCustodia = z.object({
  facturaLineaId: z.uuid(),
  sku: z.string(),
  nombre: z.string(),
  unidad: z.string(),
  bodega: Ref,
  facturada: z.string(),
  entregada: z.string(),
  cancelada: z.string(),
  /** En órdenes de alistamiento o de salida que aún no salen. */
  enProceso: z.string(),
  /** Lo que el cliente puede pedir en un vale. */
  pendiente: z.string(),
});
export type LineaCustodia = z.infer<typeof LineaCustodia>;

export const EstadoCustodia = z.object({
  cliente: z.object({ id: z.uuid(), razonSocial: z.string(), identificacion: z.string() }),
  diasAlerta: z.number().int(),
  facturas: z.array(
    z.object({
      id: z.uuid(),
      documento: z.string(),
      fechaEmision: z.iso.datetime(),
      dias: z.number().int(),
      alerta: z.boolean(),
      lineas: z.array(LineaCustodia),
      vales: z.array(z.object({ id: z.uuid(), numero: z.string(), creadoEn: z.iso.datetime(), persona: z.string() })),
    }),
  ),
  autorizados: z.array(z.object({ id: z.uuid(), nombre: z.string(), identificacion: z.string(), cargo: z.string().nullable() })),
});
export type EstadoCustodia = z.infer<typeof EstadoCustodia>;

export const FirmaVale = z.discriminatedUnion('tipo', [
  /** Trazo SVG capturado en pantalla o tableta. */
  z.object({ tipo: z.literal('DIGITAL'), trazo: z.string().min(10, 'Firme en el recuadro').max(60_000, 'La firma es demasiado extensa') }),
  /** Firmará el vale impreso. */
  z.object({ tipo: z.literal('FISICA') }),
]);
export type FirmaVale = z.infer<typeof FirmaVale>;

/** POST /entregas/vales */
export const NuevoVale = z
  .object({
    facturaId: z.uuid(),
    personaAutorizadaId: z.uuid({ error: 'Elija quién retira' }),
    lineas: z
      .array(z.object({ facturaLineaId: z.uuid(), cantidad: Cantidad.refine((v) => Number(v) > 0, 'Debe ser mayor que cero') }))
      .min(1, 'Indique qué se retira')
      .max(200),
    firma: FirmaVale,
    identificacionVerificada: z.literal(true, { error: 'Verifique el documento de quien retira' }),
    observaciones: TextoOpcional,
  })
  .superRefine((v, ctx) => {
    const vistos = new Set<string>();
    v.lineas.forEach((l, i) => {
      if (vistos.has(l.facturaLineaId)) ctx.addIssue({ code: 'custom', path: ['lineas', i], message: 'Línea repetida' });
      vistos.add(l.facturaLineaId);
    });
  });
export type NuevoVale = z.input<typeof NuevoVale>;
export type NuevoValeValidado = z.output<typeof NuevoVale>;

export const ValeEmitido = z.object({ id: z.uuid(), numero: z.string(), alistamiento: z.object({ numero: z.string(), bodega: z.string() }) });
export type ValeEmitido = z.infer<typeof ValeEmitido>;

export const ValeDetalle = z.object({
  id: z.uuid(),
  numero: z.string(),
  creadoEn: z.iso.datetime(),
  factura: z.object({ id: z.uuid(), documento: z.string(), fechaEmision: z.iso.datetime() }),
  cliente: z.object({ razonSocial: z.string(), identificacion: z.string() }),
  persona: z.object({ nombre: z.string(), identificacion: z.string(), cargo: z.string().nullable() }),
  firmaTrazo: z.string().nullable(),
  firmaFisica: z.boolean(),
  emitidoPor: z.string(),
  bodega: z.string(),
  observaciones: z.string().nullable(),
  lineas: z.array(z.object({ sku: z.string(), nombre: z.string(), unidad: z.string(), cantidad: z.string(), pendienteDespues: z.string() })),
  alistamiento: z.object({ numero: z.string(), estado: EstadoAlistamiento }),
  salida: z.object({ id: z.uuid(), numero: z.string(), estado: EstadoOrdenSalida }).nullable(),
});
export type ValeDetalle = z.infer<typeof ValeDetalle>;

/** GET /entregas/custodia/antiguedad — RF-15: saldos que superan la política de almacenamiento. */
export const AntiguedadCustodia = z.object({
  diasAlerta: z.number().int(),
  elementos: z.array(
    z.object({
      cliente: z.object({ id: z.uuid(), razonSocial: z.string() }),
      factura: z.object({ id: z.uuid(), documento: z.string(), fechaEmision: z.iso.datetime() }),
      dias: z.number().int(),
      alerta: z.boolean(),
      lineas: z.number().int(),
      unidades: z.string(),
    }),
  ),
});
export type AntiguedadCustodia = z.infer<typeof AntiguedadCustodia>;

export const FiltroConciliacion = z.object({ bodegaId: z.uuid().optional(), soloDescuadres: z.enum(['true', 'false']).default('false').transform((v) => v === 'true') });
export type FiltroConciliacion = z.input<typeof FiltroConciliacion>;
export type FiltroConciliacionValidado = z.output<typeof FiltroConciliacion>;

/** RF-15: físico = disponible + reservado + custodia, y la custodia del saldo = lo pendiente por documentos. */
export const ConciliacionCustodia = z.object({
  filas: z.array(
    z.object({
      producto: z.object({ id: z.uuid(), sku: z.string(), nombre: z.string() }),
      bodega: Ref,
      fisico: z.string(),
      disponible: z.string(),
      reservado: z.string(),
      custodia: z.string(),
      custodiaDocumentos: z.string(),
      diferencia: z.string(),
      cuadra: z.boolean(),
    }),
  ),
  productos: z.number().int(),
  descuadres: z.number().int(),
});
export type ConciliacionCustodia = z.infer<typeof ConciliacionCustodia>;