import { z } from 'zod';

/**
 * RF-03 · Documentos con numeración consecutiva. `requiereResolucion`: numeración
 * autorizada por la DIAN (resolución con prefijo, rango y vigencia).
 */
export const TIPOS_DOCUMENTO = {
  FACTURA_ELECTRONICA: { titulo: 'Factura electrónica de venta', requiereResolucion: true },
  TIRILLA_POS: { titulo: 'Documento equivalente POS', requiereResolucion: true },
  FACTURA_CONTINGENCIA: { titulo: 'Factura de contingencia', requiereResolucion: true },
  NOTA_CREDITO: { titulo: 'Nota crédito', requiereResolucion: false },
  NOTA_DEBITO: { titulo: 'Nota débito', requiereResolucion: false },
  REMISION: { titulo: 'Remisión', requiereResolucion: false },
  RECIBO_CAJA: { titulo: 'Recibo de caja', requiereResolucion: false },
  ORDEN_COMPRA: { titulo: 'Orden de compra', requiereResolucion: false },
  RECEPCION: { titulo: 'Recepción de mercancía', requiereResolucion: false },
  TRASLADO: { titulo: 'Traslado entre bodegas', requiereResolucion: false },
  AJUSTE: { titulo: 'Ajuste de inventario', requiereResolucion: false },
  COTIZACION: { titulo: 'Cotización', requiereResolucion: false },
  PREVENTA: { titulo: 'Preventa', requiereResolucion: false },
  VALE_RETIRO: { titulo: 'Vale de retiro', requiereResolucion: false },
  ORDEN_SALIDA: { titulo: 'Orden de salida', requiereResolucion: false },
  SANGRIA: { titulo: 'Sangría de caja', requiereResolucion: false },
  COMPROBANTE_EGRESO: { titulo: 'Comprobante de egreso', requiereResolucion: false },
  CONTEO: { titulo: 'Conteo de inventario', requiereResolucion: false },
} as const satisfies Record<string, { titulo: string; requiereResolucion: boolean }>;

export type TipoDocumento = keyof typeof TIPOS_DOCUMENTO;
export const TipoDocumento = z.enum(Object.keys(TIPOS_DOCUMENTO) as [TipoDocumento, ...TipoDocumento[]]);
export const requiereResolucion = (t: TipoDocumento): boolean => TIPOS_DOCUMENTO[t].requiereResolucion;

/** RF-03 · Alerta preventiva al consumir el 85 % del rango… */
export const UMBRAL_ALERTA_USO = 0.85;
/** …o 15 días antes del vencimiento de la resolución. */
export const DIAS_ALERTA_VENCIMIENTO = 15;

export const EstadoRegistro = z.enum(['ACTIVO', 'INACTIVO']);
export type EstadoRegistro = z.infer<typeof EstadoRegistro>;

/** Prefijo DIAN: hasta 4 caracteres alfanuméricos. */
export const Prefijo = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{1,4}$/, 'De 1 a 4 letras o números, sin espacios');
const NumeroRango = z.coerce
  .number({ error: 'Ingrese un número' })
  .int('Debe ser un número entero')
  .positive('Debe ser mayor que cero')
  .max(Number.MAX_SAFE_INTEGER);
const Fecha = z.iso.date({ error: 'Fecha inválida (AAAA-MM-DD)' });

/** POST /api/v1/fiscal/resoluciones */
export const NuevaResolucion = z
  .object({
    tipoDocumento: TipoDocumento,
    numeroResolucion: z
      .string()
      .trim()
      .regex(/^[0-9A-Za-z-]{4,40}$/, 'Número de resolución inválido'),
    prefijo: Prefijo,
    numeroDesde: NumeroRango,
    numeroHasta: NumeroRango,
    vigenteDesde: Fecha,
    vigenteHasta: Fecha,
  })
  .superRefine((d, ctx) => {
    if (!requiereResolucion(d.tipoDocumento)) {
      ctx.addIssue({ code: 'custom', path: ['tipoDocumento'], message: 'Este documento no usa resolución DIAN: cree directamente su consecutivo' });
    }
    if (d.numeroHasta < d.numeroDesde) ctx.addIssue({ code: 'custom', path: ['numeroHasta'], message: 'Debe ser mayor o igual que el número inicial' });
    if (d.vigenteHasta < d.vigenteDesde) ctx.addIssue({ code: 'custom', path: ['vigenteHasta'], message: 'Debe ser posterior al inicio de la vigencia' });
  });
export type NuevaResolucion = z.input<typeof NuevaResolucion>;
export type NuevaResolucionValidada = z.output<typeof NuevaResolucion>;

export const Resolucion = z.object({
  id: z.uuid(),
  tipoDocumento: TipoDocumento,
  numeroResolucion: z.string(),
  prefijo: z.string(),
  numeroDesde: z.number(),
  numeroHasta: z.number(),
  vigenteDesde: z.iso.date(),
  vigenteHasta: z.iso.date(),
  esContingencia: z.boolean(),
  estado: EstadoRegistro,
  /** Números ya emitidos en todos sus consecutivos. */
  usados: z.number(),
  porcentajeUso: z.number(),
  /** Negativo si ya venció. */
  diasRestantes: z.number(),
  consecutivos: z.number(),
});
export type Resolucion = z.infer<typeof Resolucion>;
export const ListaResoluciones = z.object({ elementos: z.array(Resolucion) });
export type ListaResoluciones = z.infer<typeof ListaResoluciones>;

export const AlcanceConsecutivo = z.enum(['GLOBAL', 'SUCURSAL', 'TERMINAL']);
export type AlcanceConsecutivo = z.infer<typeof AlcanceConsecutivo>;

/** POST /api/v1/fiscal/consecutivos */
export const NuevoConsecutivo = z
  .object({
    tipoDocumento: TipoDocumento,
    /** Obligatoria para documentos con resolución DIAN; de ella se toma el prefijo. */
    resolucionId: z.uuid().optional(),
    /** Solo para documentos internos (sin resolución). */
    prefijo: Prefijo.optional(),
    alcance: AlcanceConsecutivo,
    sucursalId: z.uuid().optional(),
    terminalId: z.uuid().optional(),
    rangoDesde: NumeroRango,
    rangoHasta: NumeroRango,
    /** Próximo número a emitir. Al migrar desde otro sistema, el que sigue al último usado. */
    siguiente: NumeroRango.optional(),
  })
  .superRefine((d, ctx) => {
    if (requiereResolucion(d.tipoDocumento) && !d.resolucionId) {
      ctx.addIssue({ code: 'custom', path: ['resolucionId'], message: 'Seleccione la resolución DIAN que autoriza esta numeración' });
    }
    if (!requiereResolucion(d.tipoDocumento) && !d.prefijo) ctx.addIssue({ code: 'custom', path: ['prefijo'], message: 'Ingrese el prefijo' });
    if (d.alcance === 'SUCURSAL' && !d.sucursalId) ctx.addIssue({ code: 'custom', path: ['sucursalId'], message: 'Seleccione la sucursal' });
    if (d.alcance === 'TERMINAL' && !d.terminalId) ctx.addIssue({ code: 'custom', path: ['terminalId'], message: 'Seleccione la terminal' });
    if (d.rangoHasta < d.rangoDesde) ctx.addIssue({ code: 'custom', path: ['rangoHasta'], message: 'Debe ser mayor o igual que el número inicial' });
    if (d.siguiente !== undefined && (d.siguiente < d.rangoDesde || d.siguiente > d.rangoHasta)) {
      ctx.addIssue({ code: 'custom', path: ['siguiente'], message: 'Debe estar dentro del rango' });
    }
  });
export type NuevoConsecutivo = z.input<typeof NuevoConsecutivo>;
export type NuevoConsecutivoValidado = z.output<typeof NuevoConsecutivo>;

const Referencia = z.object({ id: z.uuid(), codigo: z.string(), nombre: z.string() });

export const Consecutivo = z.object({
  id: z.uuid(),
  tipoDocumento: TipoDocumento,
  prefijo: z.string(),
  resolucion: z.object({ id: z.uuid(), numero: z.string(), vigenteHasta: z.iso.date() }).nullable(),
  alcance: AlcanceConsecutivo,
  sucursal: Referencia.nullable(),
  terminal: Referencia.nullable(),
  rangoDesde: z.number(),
  rangoHasta: z.number(),
  siguiente: z.number(),
  usados: z.number(),
  disponibles: z.number(),
  porcentajeUso: z.number(),
  estado: EstadoRegistro,
});
export type Consecutivo = z.infer<typeof Consecutivo>;
export const ListaConsecutivos = z.object({ elementos: z.array(Consecutivo) });
export type ListaConsecutivos = z.infer<typeof ListaConsecutivos>;

export const TipoAlertaFiscal = z.enum(['USO_RANGO', 'RANGO_AGOTADO', 'VENCE_PRONTO', 'VENCIDA']);
export type TipoAlertaFiscal = z.infer<typeof TipoAlertaFiscal>;

export const AlertaFiscal = z.object({
  /** Estable entre consultas: permite marcar alertas vistas en el cliente. */
  clave: z.string(),
  tipo: TipoAlertaFiscal,
  severidad: z.enum(['ADVERTENCIA', 'CRITICA']),
  titulo: z.string(),
  detalle: z.string(),
  referencia: z.object({ tipo: z.enum(['resolucion', 'consecutivo']), id: z.uuid() }),
});
export type AlertaFiscal = z.infer<typeof AlertaFiscal>;
export const ListaAlertasFiscales = z.object({ elementos: z.array(AlertaFiscal) });
export type ListaAlertasFiscales = z.infer<typeof ListaAlertasFiscales>;

/** PATCH …/estado — activar o inactivar (los registros fiscales nunca se borran). */
export const CambioEstado = z.object({ estado: EstadoRegistro });
export type CambioEstado = z.infer<typeof CambioEstado>;