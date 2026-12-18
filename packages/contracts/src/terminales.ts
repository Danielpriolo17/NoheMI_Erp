import { z } from 'zod';
import { EstadoRegistro, TipoDocumento } from './fiscal';

/** RF-04 · Tipos de estación de trabajo. */
export const TIPOS_TERMINAL = {
  POS: 'Caja POS',
  VENDEDOR: 'Estación de vendedor (preventa)',
  COLECTOR: 'Colector de bodega',
  MOVIL: 'Dispositivo móvil de despacho',
  PORTERIA: 'Portería',
} as const;
export type TipoTerminal = keyof typeof TIPOS_TERMINAL;
export const TipoTerminal = z.enum(Object.keys(TIPOS_TERMINAL) as [TipoTerminal, ...TipoTerminal[]]);

export const BAUDIOS_BASCULA = [2400, 4800, 9600, 19200] as const;

/** Periféricos de la estación (RF-04). Se guardan en `terminal.config_perifericos`. */
export const Perifericos = z
  .object({
    /** Nombre de la impresora térmica en el sistema operativo o cola de impresión. */
    impresoraTirillas: z.string().trim().max(120).optional(),
    anchoTirillaMm: z.union([z.literal(58), z.literal(80)]).optional(),
    /** Impresora láser o matriz para remisiones y documentos tamaño carta. */
    impresoraDocumentos: z.string().trim().max(120).optional(),
    /** Cajón monedero conectado a la impresora de tirillas (pulso RJ-11). */
    cajonMonedero: z.boolean().default(false),
    /** Lector de código de barras en modo teclado (HID). */
    lectorCodigoBarras: z.boolean().default(false),
    bascula: z
      .object({
        puerto: z.string().trim().min(1, 'Ingrese el puerto (ej. COM3 o /dev/ttyUSB0)').max(40),
        baudios: z.union([z.literal(2400), z.literal(4800), z.literal(9600), z.literal(19200)]),
      })
      .optional(),
  })
  .superRefine((p, ctx) => {
    if (p.cajonMonedero && !p.impresoraTirillas) {
      ctx.addIssue({ code: 'custom', path: ['cajonMonedero'], message: 'El cajón se abre desde la impresora de tirillas: configúrela primero' });
    }
    if (p.impresoraTirillas && !p.anchoTirillaMm) ctx.addIssue({ code: 'custom', path: ['anchoTirillaMm'], message: 'Seleccione el ancho del papel' });
  });
export type Perifericos = z.output<typeof Perifericos>;

export const CodigoTerminal = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9-]{3,30}$/, 'De 3 a 30 letras, números o guiones (ej. CAJA-01)');

/** Monto en pesos con hasta 2 decimales, como texto para no perder precisión. */
export const Monto = z
  .string()
  .trim()
  .regex(/^\d{1,16}(\.\d{1,2})?$/, 'Monto inválido');

const DatosTerminal = z.object({
  nombre: z.string().trim().min(3, 'Mínimo 3 caracteres').max(80),
  tipo: TipoTerminal,
  sucursalId: z.uuid({ error: 'Seleccione la sucursal' }),
  bodegaDescargaId: z.uuid().nullable().default(null),
  /** Tope de efectivo en cajón: al superarlo se exige sangría (RF-19). Obligatorio en cajas POS. */
  topeEfectivo: Monto.nullable().default(null),
  inactividadMinutos: z.coerce.number().int().min(1, 'Mínimo 1 minuto').max(60, 'Máximo 60 minutos'),
  perifericos: Perifericos,
});

const reglasTerminal = (d: z.output<typeof DatosTerminal>, ctx: z.RefinementCtx) => {
  if (d.tipo === 'POS' && !d.topeEfectivo) ctx.addIssue({ code: 'custom', path: ['topeEfectivo'], message: 'Las cajas POS requieren tope de efectivo' });
  if (d.topeEfectivo !== null && Number(d.topeEfectivo) <= 0) ctx.addIssue({ code: 'custom', path: ['topeEfectivo'], message: 'Debe ser mayor que cero' });
};

/** POST /api/v1/terminales */
export const NuevaTerminal = DatosTerminal.extend({ codigo: CodigoTerminal }).superRefine(reglasTerminal);
export type NuevaTerminal = z.input<typeof NuevaTerminal>;
export type NuevaTerminalValidada = z.output<typeof NuevaTerminal>;

/** PUT /api/v1/terminales/:id — el código no cambia (lo usan las sesiones y la contingencia). */
export const EdicionTerminal = DatosTerminal.extend({ estado: EstadoRegistro }).superRefine(reglasTerminal);
export type EdicionTerminal = z.input<typeof EdicionTerminal>;
export type EdicionTerminalValidada = z.output<typeof EdicionTerminal>;

const Ref = z.object({ id: z.uuid(), codigo: z.string(), nombre: z.string() });

export const Terminal = z.object({
  id: z.uuid(),
  codigo: z.string(),
  nombre: z.string(),
  tipo: TipoTerminal,
  sucursal: Ref,
  bodegaDescarga: Ref.nullable(),
  topeEfectivo: z.string().nullable(),
  inactividadMinutos: z.number(),
  perifericos: Perifericos,
  estado: EstadoRegistro,
  consecutivos: z.array(z.object({ id: z.uuid(), tipoDocumento: TipoDocumento, prefijo: z.string() })),
  /** Configuración incompleta para operar (p. ej. caja POS sin consecutivo de venta). */
  advertencias: z.array(z.string()),
});
export type Terminal = z.infer<typeof Terminal>;
export const ListaTerminales = z.object({ elementos: z.array(Terminal) });
export type ListaTerminales = z.infer<typeof ListaTerminales>;

export const Sucursal = Ref.extend({
  bodegas: z.array(Ref.extend({ tipo: z.string(), permiteFacturacion: z.boolean() })),
});
export type Sucursal = z.infer<typeof Sucursal>;
export const ListaSucursales = z.object({ elementos: z.array(Sucursal) });
export type ListaSucursales = z.infer<typeof ListaSucursales>;