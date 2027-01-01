/**
 * Contratos de despachos (RF-16): zonas de reparto con su tarifa de flete, vehículos con su
 * capacidad en toneladas y m³, entregas a domicilio por despachar, planillas de ruta con su
 * cargue y el manifiesto de carga con el QR de cada entrega para portería (CB-07).
 */
import { z } from 'zod';

const TextoOpcional = z
  .string()
  .trim()
  .max(250, 'Máximo 250 caracteres')
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .default(null);
const Dinero = z
  .string()
  .trim()
  .regex(/^\d{1,14}(\.\d{1,2})?$/, 'Valor con hasta 2 decimales (use punto)');
const Capacidad = (decimales: number, etiqueta: string) =>
  z
    .string()
    .trim()
    .regex(new RegExp(`^\\d{1,9}(\\.\\d{1,${decimales}})?$`), `${etiqueta} con hasta ${decimales} decimales (use punto)`)
    .refine((v) => Number(v) > 0, `${etiqueta} debe ser mayor que cero`);
const Fecha = z.iso.date('Fecha no válida');
const Ref = z.object({ id: z.uuid(), nombre: z.string() });
const EstadoRegistro = z.enum(['ACTIVO', 'INACTIVO']);

// — Zonas de reparto —

export const Zona = z.object({
  id: z.uuid(),
  codigo: z.string(),
  nombre: z.string(),
  sucursal: Ref,
  /** Costo del viaje a la zona: base de la liquidación del flete. */
  tarifaFleteBase: z.string(),
  estado: EstadoRegistro,
});
export type Zona = z.infer<typeof Zona>;
export const ListaZonas = z.array(Zona);

export const DatosZona = z.object({
  codigo: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{2,20}$/, 'De 2 a 20 letras, números o guiones'),
  nombre: z.string().trim().min(3, 'Mínimo 3 caracteres').max(80, 'Máximo 80 caracteres'),
  sucursalId: z.uuid('Elija la sede'),
  tarifaFleteBase: Dinero,
  estado: EstadoRegistro.default('ACTIVO'),
});
export type DatosZona = z.input<typeof DatosZona>;
export type DatosZonaValidados = z.output<typeof DatosZona>;

// — Vehículos —

export const TipoVehiculo = z.enum(['PROPIO', 'TERCERO']);
export type TipoVehiculo = z.infer<typeof TipoVehiculo>;

export const Vehiculo = z.object({
  id: z.uuid(),
  placa: z.string(),
  descripcion: z.string().nullable(),
  tipo: TipoVehiculo,
  capacidadKg: z.string(),
  capacidadM3: z.string(),
  transportador: z.object({ id: z.uuid(), razonSocial: z.string() }).nullable(),
  estado: EstadoRegistro,
  /** Ruta en cargue o en camino que lo tiene ocupado. */
  enUso: z.string().nullable(),
});
export type Vehiculo = z.infer<typeof Vehiculo>;
export const ListaVehiculos = z.array(Vehiculo);

export const DatosVehiculo = z
  .object({
    placa: z
      .string()
      .trim()
      .toUpperCase()
      .transform((v) => v.replace(/[\s-]/g, ''))
      .pipe(z.string().regex(/^[A-Z]{3}\d{2}[0-9A-Z]$/, 'Placa colombiana: ABC123 o ABC12D')),
    descripcion: TextoOpcional.pipe(z.string().max(80, 'Máximo 80 caracteres').nullable()),
    tipo: TipoVehiculo,
    capacidadKg: Capacidad(2, 'La capacidad en kg'),
    capacidadM3: Capacidad(3, 'La capacidad en m³'),
    /** Tercero que presta el servicio: obligatorio si el vehículo es tercerizado. */
    transportadorId: z.uuid().nullable().default(null),
    estado: EstadoRegistro.default('ACTIVO'),
  })
  .refine((v) => v.tipo === 'PROPIO' || v.transportadorId !== null, { message: 'Elija el transportador del vehículo tercerizado', path: ['transportadorId'] })
  .transform((v) => (v.tipo === 'PROPIO' ? { ...v, transportadorId: null } : v));
export type DatosVehiculo = z.input<typeof DatosVehiculo>;
export type DatosVehiculoValidados = z.output<typeof DatosVehiculo>;

/** GET /despachos/opciones — lo necesario para planear: zonas, vehículos, conductores y transportadores. */
export const OpcionesDespacho = z.object({
  /** Con los domicilios alistados que esperan ruta en cada sede. */
  sucursales: z.array(Ref.extend({ porDespachar: z.number().int() })),
  zonas: ListaZonas,
  vehiculos: ListaVehiculos,
  conductores: z.array(z.object({ id: z.uuid(), nombre: z.string(), enRuta: z.string().nullable() })),
  transportadores: z.array(z.object({ id: z.uuid(), razonSocial: z.string(), identificacion: z.string() })),
});
export type OpcionesDespacho = z.infer<typeof OpcionesDespacho>;

// — Entregas a domicilio por despachar —

export const DireccionEntrega = z.object({
  obra: z.string(),
  direccion: z.string(),
  ciudad: z.string().nullable(),
  contacto: z.string().nullable(),
  telefono: z.string().nullable(),
  indicaciones: z.string().nullable(),
});
export type DireccionEntrega = z.infer<typeof DireccionEntrega>;

export const EntregaDomicilio = z.object({
  salidaId: z.uuid(),
  numero: z.string(),
  estado: z.string(),
  factura: z.object({ id: z.uuid(), documento: z.string() }),
  cliente: z.string(),
  sucursal: Ref,
  zona: Ref.nullable(),
  direccion: DireccionEntrega.nullable(),
  pesoKg: z.string(),
  volumenM3: z.string(),
  /** Algún producto no tiene peso o volumen en el maestro: el total se queda corto. */
  sinMedidas: z.boolean(),
  lineas: z.number().int(),
  creadoEn: z.iso.datetime(),
});
export type EntregaDomicilio = z.infer<typeof EntregaDomicilio>;

export const FiltroPendientes = z.object({
  sucursalId: z.uuid().optional(),
  zonaId: z.union([z.uuid(), z.literal('SIN_ZONA')]).optional(),
});
export type FiltroPendientes = z.input<typeof FiltroPendientes>;
export type FiltroPendientesValidado = z.output<typeof FiltroPendientes>;

/** GET /despachos/pendientes — en bodega todavía (ciclo RF-16) y listas para cargar. */
export const PendientesDespacho = z.object({
  enBodega: z.array(
    z.object({
      alistamientoId: z.uuid(),
      numero: z.string(),
      estado: z.enum(['PENDIENTE', 'EN_ALISTAMIENTO']),
      factura: z.object({ id: z.uuid(), documento: z.string() }),
      cliente: z.string(),
      zona: Ref.nullable(),
      obra: z.string().nullable(),
      creadoEn: z.iso.datetime(),
    }),
  ),
  listas: z.array(EntregaDomicilio),
});
export type PendientesDespacho = z.infer<typeof PendientesDespacho>;

// — Rutas —

export const EstadoRuta = z.enum(['PLANEADA', 'EN_CARGUE', 'EN_RUTA', 'FINALIZADA', 'ANULADA']);
export type EstadoRuta = z.infer<typeof EstadoRuta>;

const CamposRuta = {
  fecha: Fecha,
  zonaId: z.uuid().nullable().default(null),
  vehiculoId: z.uuid('Elija el vehículo'),
  conductorId: z.uuid('Elija el conductor'),
  observaciones: TextoOpcional,
};

/** POST /despachos/rutas — planilla nueva con sus entregas. */
export const NuevaRuta = z.object({
  ...CamposRuta,
  sucursalId: z.uuid('Elija la sede'),
  salidaIds: z.array(z.uuid()).min(1, 'Elija al menos una entrega').max(60, 'Máximo 60 entregas por ruta'),
});
export type NuevaRuta = z.input<typeof NuevaRuta>;
export type NuevaRutaValidada = z.output<typeof NuevaRuta>;

/** PUT /despachos/rutas/:id — solo planeada: datos y entregas que lleva (la lista completa). */
export const CambioRuta = z.object({
  ...CamposRuta,
  salidaIds: z.array(z.uuid()).min(1, 'La ruta debe llevar al menos una entrega').max(60, 'Máximo 60 entregas por ruta'),
});
export type CambioRuta = z.input<typeof CambioRuta>;
export type CambioRutaValidado = z.output<typeof CambioRuta>;

export const AnulacionRuta = z.object({ motivo: z.string().trim().min(5, 'Explique el motivo (mínimo 5 caracteres)').max(250, 'Máximo 250 caracteres') });
export type AnulacionRuta = z.infer<typeof AnulacionRuta>;

export const FiltroRutas = z.object({
  estado: z.union([z.enum(['ACTIVAS', 'CERRADAS']), EstadoRuta]).default('ACTIVAS'),
  fecha: Fecha.optional(),
  sucursalId: z.uuid().optional(),
});
export type FiltroRutas = z.input<typeof FiltroRutas>;
export type FiltroRutasValidado = z.output<typeof FiltroRutas>;

const VehiculoRuta = z.object({ id: z.uuid(), placa: z.string(), descripcion: z.string().nullable(), tipo: TipoVehiculo, capacidadKg: z.string(), capacidadM3: z.string() });

export const RutaResumen = z.object({
  id: z.uuid(),
  numero: z.string(),
  fecha: Fecha,
  estado: EstadoRuta,
  sucursal: Ref,
  zona: Ref.nullable(),
  vehiculo: VehiculoRuta,
  conductor: Ref,
  entregas: z.number().int(),
  /** Entregas que ya pasaron portería. */
  validadas: z.number().int(),
  pesoKg: z.string(),
  volumenM3: z.string(),
  creadoEn: z.iso.datetime(),
});
export type RutaResumen = z.infer<typeof RutaResumen>;

export const ListaRutas = z.object({ total: z.number().int(), elementos: z.array(RutaResumen) });
export type ListaRutas = z.infer<typeof ListaRutas>;

export const EntregaRuta = EntregaDomicilio.extend({
  porteria: z.object({ en: z.iso.datetime(), por: z.string() }).nullable(),
  productos: z.array(z.object({ sku: z.string(), nombre: z.string(), unidad: z.string(), cantidadBase: z.string() })),
});
export type EntregaRuta = z.infer<typeof EntregaRuta>;

export const RutaDetalle = RutaResumen.extend({
  observaciones: z.string().nullable(),
  creadaPor: z.string(),
  cargue: z.object({ en: z.iso.datetime(), por: z.string() }).nullable(),
  salioEn: z.iso.datetime().nullable(),
  anulacion: z.object({ en: z.iso.datetime(), por: z.string(), motivo: z.string() }).nullable(),
  entregasDetalle: z.array(EntregaRuta),
  permisos: z.object({ editar: z.boolean(), cargar: z.boolean(), volverAPlanear: z.boolean(), anular: z.boolean() }),
});
export type RutaDetalle = z.infer<typeof RutaDetalle>;

/** GET /despachos/rutas/:id/manifiesto — planilla imprimible; los QR solo mientras la ruta está en cargue. */
export const ManifiestoRuta = RutaDetalle.extend({
  codigos: z.array(z.object({ salidaId: z.uuid(), codigo: z.string(), qr: z.string() })),
  /** Consolidado de lo que se sube al vehículo. */
  carga: z.array(z.object({ sku: z.string(), nombre: z.string(), unidad: z.string(), cantidadBase: z.string(), pesoKg: z.string() })),
});
export type ManifiestoRuta = z.infer<typeof ManifiestoRuta>;