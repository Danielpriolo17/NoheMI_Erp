/**
 * Contratos de clientes (RF-12): identificación tributaria, obras y direcciones de entrega,
 * personas autorizadas para retirar material, condiciones comerciales y estado del cupo de
 * crédito. Los valores en pesos viajan como texto decimal con punto.
 */
import { z } from 'zod';
import { ContactoTercero, RegimenTributario, TipoIdentificacion } from './compras';
import { SegmentoCliente } from './precios';

const opcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres`)
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .default(null);
const Dinero = z
  .string()
  .trim()
  .regex(/^\d{1,13}(\.\d{1,2})?$/, 'Valor en pesos con hasta 2 decimales (use punto)');
const Dias = (max: number) =>
  z.coerce.number({ error: 'Escriba un número de días' }).int('Solo días enteros').min(0, 'No puede ser negativo').max(max, `Máximo ${max} días`);
const Estado = z.enum(['ACTIVO', 'INACTIVO']);
const Coordenada = (max: number) =>
  z
    .string()
    .trim()
    .transform((v) => (v === '' ? null : v.replace(',', '.')))
    .nullable()
    .default(null)
    .refine((v) => v === null || (/^-?\d{1,3}(\.\d{1,6})?$/.test(v) && Math.abs(Number(v)) <= max), `Coordenada entre -${max} y ${max} con hasta 6 decimales`);

// — Condiciones comerciales y crédito —

/** Segmento, lista, cupo y plazo: los fija cartera (finanzas:editar), nunca quien vende. */
export const CondicionesCliente = z
  .object({
    segmento: SegmentoCliente,
    listaPrecioId: z.uuid({ error: 'Seleccione la lista de precios' }),
    cupoCredito: Dinero.default('0'),
    plazoDias: Dias(365).default(0),
    diasGracia: Dias(180).default(0),
    vendedorId: z.uuid().nullable().default(null),
  })
  .superRefine((d, ctx) => {
    const conCupo = Number(d.cupoCredito) > 0;
    if (conCupo && d.plazoDias === 0) ctx.addIssue({ code: 'custom', path: ['plazoDias'], message: 'Con cupo de crédito defina el plazo en días' });
    if (!conCupo && d.plazoDias > 0) ctx.addIssue({ code: 'custom', path: ['cupoCredito'], message: 'Con plazo de crédito defina el cupo' });
    if (!conCupo && d.diasGracia > 0) ctx.addIssue({ code: 'custom', path: ['diasGracia'], message: 'Los días de gracia solo aplican a clientes con crédito' });
  });
export type CondicionesCliente = z.input<typeof CondicionesCliente>;
export type CondicionesClienteValidadas = z.output<typeof CondicionesCliente>;

/** POST /ventas/clientes */
export const NuevoCliente = ContactoTercero.extend({
  tipoIdentificacion: TipoIdentificacion,
  numeroIdentificacion: z.string().trim().min(3, 'Escriba la identificación').max(25),
  dv: z
    .string()
    .trim()
    .regex(/^\d?$/, 'Un solo dígito')
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .default(null),
  /** Solo con permiso de cartera. Sin él: segmento mostrador, lista predeterminada y de contado. */
  condiciones: CondicionesCliente.nullable().default(null),
});
export type NuevoCliente = z.input<typeof NuevoCliente>;
export type NuevoClienteValidado = z.output<typeof NuevoCliente>;

/** PUT /ventas/clientes/:id — la identificación no se edita: el tercero es único por ella. */
export const EdicionCliente = ContactoTercero.extend({ estado: Estado });
export type EdicionCliente = z.input<typeof EdicionCliente>;
export type EdicionClienteValidada = z.output<typeof EdicionCliente>;

/** POST / DELETE /ventas/clientes/:id/bloqueo — el motivo queda en la bitácora. */
export const MotivoBloqueo = z.object({
  motivo: z.string().trim().min(10, 'Explique el motivo (mínimo 10 caracteres)').max(250, 'Máximo 250 caracteres'),
});
export type MotivoBloqueo = z.infer<typeof MotivoBloqueo>;

// — Obras y personas autorizadas —

const DatosObra = z.object({
  nombreObra: z.string().trim().min(3, 'Mínimo 3 caracteres').max(120, 'Máximo 120 caracteres'),
  direccion: z.string().trim().min(5, 'Escriba la dirección completa').max(250, 'Máximo 250 caracteres'),
  ciudad: opcional(80),
  zonaId: z.uuid().nullable().default(null),
  contacto: opcional(120),
  telefono: opcional(40),
  indicaciones: opcional(250),
  latitud: Coordenada(90),
  longitud: Coordenada(180),
});
const coordenadasCompletas = (d: { latitud: string | null; longitud: string | null }, ctx: z.RefinementCtx) => {
  if ((d.latitud === null) !== (d.longitud === null)) ctx.addIssue({ code: 'custom', path: [d.latitud === null ? 'latitud' : 'longitud'], message: 'Escriba latitud y longitud, o ninguna' });
};
export const NuevaObra = DatosObra.superRefine(coordenadasCompletas);
export type NuevaObra = z.input<typeof NuevaObra>;
export type NuevaObraValidada = z.output<typeof NuevaObra>;
export const EdicionObra = DatosObra.extend({ estado: Estado }).superRefine(coordenadasCompletas);
export type EdicionObra = z.input<typeof EdicionObra>;
export type EdicionObraValidada = z.output<typeof EdicionObra>;

const DatosAutorizado = z.object({
  nombre: z.string().trim().min(3, 'Escriba el nombre completo').max(150, 'Máximo 150 caracteres'),
  /** Sin puntos ni espacios: 1.023.456 → 1023456 */
  numeroIdentificacion: z
    .string()
    .trim()
    .transform((v) => v.toUpperCase().replace(/[.\s]/g, ''))
    .pipe(z.string().regex(/^[A-Z0-9-]{3,20}$/, 'Documento de 3 a 20 letras o dígitos')),
  cargo: opcional(80),
  telefono: opcional(40),
});
export const NuevoAutorizado = DatosAutorizado;
export type NuevoAutorizado = z.input<typeof NuevoAutorizado>;
export type NuevoAutorizadoValidado = z.output<typeof NuevoAutorizado>;
export const EdicionAutorizado = DatosAutorizado.extend({ estado: Estado });
export type EdicionAutorizado = z.input<typeof EdicionAutorizado>;
export type EdicionAutorizadoValidado = z.output<typeof EdicionAutorizado>;

// — Consultas —

export const FiltroClientes = z.object({
  q: z.string().trim().max(100).optional(),
  segmento: SegmentoCliente.optional(),
  estado: z.enum(['ACTIVO', 'INACTIVO', 'TODOS']).default('ACTIVO'),
  credito: z.enum(['TODOS', 'CREDITO', 'CONTADO', 'BLOQUEADOS']).default('TODOS'),
  limite: z.coerce.number().int().min(1).max(100).default(100),
});
export type FiltroClientes = z.input<typeof FiltroClientes>;
export type FiltroClientesValidado = z.output<typeof FiltroClientes>;

/**
 * CONTADO: sin cupo · DISPONIBLE: puede comprar a crédito · AGOTADO: el cupo está usado ·
 * BLOQUEADO_MORA: facturas vencidas más allá de los días de gracia · BLOQUEADO_MANUAL: cartera
 * suspendió el crédito · INACTIVO: el cliente no puede comprar.
 */
export const EstadoCreditoCodigo = z.enum(['CONTADO', 'DISPONIBLE', 'AGOTADO', 'BLOQUEADO_MORA', 'BLOQUEADO_MANUAL', 'INACTIVO']);
export type EstadoCreditoCodigo = z.infer<typeof EstadoCreditoCodigo>;

export const EstadoCredito = z.object({
  estado: EstadoCreditoCodigo,
  cupo: z.string(),
  utilizado: z.string(),
  /** Nunca negativo: si la cartera supera el cupo, 0. */
  disponible: z.string(),
  plazoDias: z.number(),
  diasGracia: z.number(),
  vencido: z.object({ facturas: z.number(), saldo: z.string(), diasMoraMax: z.number() }),
  puedeVenderCredito: z.boolean(),
  /** Por qué no puede comprar a crédito (alerta bloqueante). */
  motivo: z.string().nullable(),
  /** Aviso que no bloquea: mora dentro de la gracia o cupo casi agotado. */
  alerta: z.string().nullable(),
});
export type EstadoCredito = z.infer<typeof EstadoCredito>;

/** GET /ventas/clientes/:id/credito?monto= — validación en tiempo real de un pedido a crédito. */
export const ConsultaCredito = z.object({ monto: Dinero.optional() });
export const ValidacionCredito = z.object({
  credito: EstadoCredito,
  monto: z.string().nullable(),
  aprobado: z.boolean(),
  motivo: z.string().nullable(),
});
export type ValidacionCredito = z.infer<typeof ValidacionCredito>;

export const ClienteResumen = z.object({
  id: z.uuid(),
  tipoIdentificacion: TipoIdentificacion,
  numeroIdentificacion: z.string(),
  dv: z.string().nullable(),
  /** NIT con puntos y DV: 900.373.115-3 */
  identificacion: z.string(),
  razonSocial: z.string(),
  ciudad: z.string().nullable(),
  telefono: z.string().nullable(),
  email: z.string().nullable(),
  segmento: SegmentoCliente,
  lista: z.object({ id: z.uuid(), nombre: z.string() }),
  cupoCredito: z.string(),
  plazoDias: z.number(),
  utilizado: z.string(),
  disponible: z.string(),
  estadoCredito: EstadoCreditoCodigo,
  estado: Estado,
});
export type ClienteResumen = z.infer<typeof ClienteResumen>;

export const ListaClientes = z.object({ elementos: z.array(ClienteResumen), hayMas: z.boolean() });
export type ListaClientes = z.infer<typeof ListaClientes>;

export const ObraCliente = z.object({
  id: z.uuid(),
  nombreObra: z.string(),
  direccion: z.string(),
  ciudad: z.string().nullable(),
  zona: z.object({ id: z.uuid(), nombre: z.string() }).nullable(),
  contacto: z.string().nullable(),
  telefono: z.string().nullable(),
  indicaciones: z.string().nullable(),
  latitud: z.string().nullable(),
  longitud: z.string().nullable(),
  estado: Estado,
});
export type ObraCliente = z.infer<typeof ObraCliente>;

export const PersonaAutorizada = z.object({
  id: z.uuid(),
  nombre: z.string(),
  numeroIdentificacion: z.string(),
  cargo: z.string().nullable(),
  telefono: z.string().nullable(),
  estado: Estado,
});
export type PersonaAutorizada = z.infer<typeof PersonaAutorizada>;

/** Factura a crédito con saldo pendiente. */
export const CuentaAbierta = z.object({
  id: z.uuid(),
  facturaId: z.uuid(),
  factura: z.string(),
  fechaEmision: z.iso.datetime(),
  fechaVencimiento: z.string(),
  valorOriginal: z.string(),
  saldo: z.string(),
  /** Días desde el vencimiento; negativo = días que faltan para vencer. */
  diasMora: z.number(),
});
export type CuentaAbierta = z.infer<typeof CuentaAbierta>;

/** Lo que la sesión puede hacer con este cliente (la API lo vuelve a validar). */
export const PermisosCliente = z.object({
  editarFicha: z.boolean(),
  editarCondiciones: z.boolean(),
  bloquear: z.boolean(),
  desbloquear: z.boolean(),
});
export type PermisosCliente = z.infer<typeof PermisosCliente>;

export const ClienteDetalle = ClienteResumen.extend({
  direccion: z.string().nullable(),
  regimen: RegimenTributario.nullable(),
  responsabilidadesFiscales: z.array(z.string()),
  diasGracia: z.number(),
  vendedor: z.object({ id: z.uuid(), nombre: z.string() }).nullable(),
  creadoPor: z.string(),
  creadoEn: z.iso.datetime(),
  /** También es proveedor: la razón social y el contacto son compartidos. */
  esProveedor: z.boolean(),
  bloqueo: z.object({ motivo: z.string(), en: z.iso.datetime(), por: z.string() }).nullable(),
  credito: EstadoCredito,
  obras: z.array(ObraCliente),
  autorizados: z.array(PersonaAutorizada),
  /** Facturas con saldo. Se omite sin consulta de cartera (finanzas:leer global). */
  cartera: z.array(CuentaAbierta).optional(),
  permisos: PermisosCliente,
});
export type ClienteDetalle = z.infer<typeof ClienteDetalle>;

export const OpcionesClientes = z.object({
  listas: z.array(z.object({ id: z.uuid(), codigo: z.string(), nombre: z.string(), segmento: SegmentoCliente, predeterminada: z.boolean() })),
  vendedores: z.array(z.object({ id: z.uuid(), nombre: z.string() })),
  zonas: z.array(z.object({ id: z.uuid(), nombre: z.string(), sucursal: z.string() })),
  /** La sesión puede fijar segmento, lista, cupo y plazo al crear. */
  fijaCondiciones: z.boolean(),
});
export type OpcionesClientes = z.infer<typeof OpcionesClientes>;

export const IdClienteCreado = z.object({ id: z.uuid(), identificacion: z.string() });
export type IdClienteCreado = z.infer<typeof IdClienteCreado>;