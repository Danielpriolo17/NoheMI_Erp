import { z } from 'zod';

/**
 * RF-01 · Acciones excepcionales que exigen autorización de supervisor "en caliente".
 * `permiso` es la facultad que debe tener el supervisor (además de `aprobacion:otorgar`).
 */
export const ACCIONES_SUPERVISADAS = {
  'factura:anular': { titulo: 'Anular factura', permiso: 'facturacion:anular' },
  'factura:reimprimir': { titulo: 'Reimprimir factura (copia)', permiso: 'facturacion:aprobar' },
  'venta:descuento_extra': { titulo: 'Descuento fuera de rango', permiso: 'facturacion:aprobar' },
  'cliente:liberar_cupo': { titulo: 'Liberar cupo de crédito bloqueado', permiso: 'finanzas:aprobar' },
  'devolucion:aprobar': { titulo: 'Autorizar devolución', permiso: 'devoluciones:aprobar' },
  'caja:abrir_cajon': { titulo: 'Abrir cajón sin venta', permiso: 'caja:aprobar' },
  'caja:entregar_base': { titulo: 'Entregar base de caja', permiso: 'caja:aprobar' },
} as const satisfies Record<string, { titulo: string; permiso: string }>;

export type CodigoAccionSupervisada = keyof typeof ACCIONES_SUPERVISADAS;
export const CodigoAccionSupervisada = z.enum(
  Object.keys(ACCIONES_SUPERVISADAS) as [CodigoAccionSupervisada, ...CodigoAccionSupervisada[]],
);

/** Segundos de validez de una autorización emitida (la BD permite hasta 10 min). */
export const VIGENCIA_APROBACION_SEGUNDOS = 120;

export const CodigoTotp = z.string().trim().regex(/^\d{6}$/, 'El código tiene 6 dígitos');

export const MetodoAutorizacion = z.enum(['TOTP', 'CLAVE']);
export type MetodoAutorizacion = z.infer<typeof MetodoAutorizacion>;

/** POST /api/v1/autorizaciones — el supervisor se identifica en la terminal del solicitante. */
export const SolicitudAutorizacion = z
  .object({
    accion: CodigoAccionSupervisada,
    recursoTipo: z.string().trim().min(1).max(60).optional(),
    recursoId: z.string().trim().min(1).max(60).optional(),
    /** Datos exactos que se aprueban (p. ej. { descuentoPct: 18 }); se guarda su sha256. */
    contexto: z.record(z.string(), z.unknown()).default({}),
    motivo: z.string().trim().min(5, 'Describa el motivo (mínimo 5 caracteres)').max(250, 'Máximo 250 caracteres'),
    supervisor: z
      .string()
      .trim()
      .toLowerCase()
      .min(3, 'Ingrese el usuario del supervisor')
      .max(60)
      .regex(/^[a-z0-9._-]+$/, 'Usuario inválido'),
    metodo: MetodoAutorizacion,
    credencial: z.string().min(1, 'Ingrese el código o la contraseña').max(256),
  })
  .superRefine((d, ctx) => {
    if (d.metodo === 'TOTP' && !/^\d{6}$/.test(d.credencial.trim())) {
      ctx.addIssue({ code: 'custom', path: ['credencial'], message: 'El PIN dinámico tiene 6 dígitos' });
    }
  });
export type SolicitudAutorizacion = z.input<typeof SolicitudAutorizacion>;
export type SolicitudAutorizacionValidada = z.output<typeof SolicitudAutorizacion>;

export const AprobacionEmitida = z.object({
  id: z.uuid(),
  accion: CodigoAccionSupervisada,
  aprobador: z.object({ id: z.uuid(), nombre: z.string() }),
  expiraEn: z.iso.datetime(),
});
export type AprobacionEmitida = z.infer<typeof AprobacionEmitida>;

// — Inscripción del PIN dinámico (TOTP) del supervisor —

export const EstadoTotp = z.object({ esSupervisor: z.boolean(), inscrito: z.boolean() });
export type EstadoTotp = z.infer<typeof EstadoTotp>;

/** POST /api/v1/auth/totp/inscripcion — exige reingresar la contraseña. */
export const InicioInscripcionTotp = z.object({ clave: z.string().min(1, 'Ingrese su contraseña').max(256) });
export type InicioInscripcionTotp = z.infer<typeof InicioInscripcionTotp>;

export const InscripcionTotpPendiente = z.object({
  /** Secreto Base32 en grupos de 4 para ingreso manual en la app autenticadora. */
  secreto: z.string(),
  uri: z.string().startsWith('otpauth://'),
  /** Código QR como data URL (image/png). */
  qr: z.string().startsWith('data:image/png;base64,'),
  expiraEn: z.iso.datetime(),
});
export type InscripcionTotpPendiente = z.infer<typeof InscripcionTotpPendiente>;

/** POST /api/v1/auth/totp/confirmar */
export const ConfirmacionTotp = z.object({ codigo: CodigoTotp });
export type ConfirmacionTotp = z.infer<typeof ConfirmacionTotp>;

// — Registro inmutable de autorizaciones (RF-01 salidas) —

export const EstadoAprobacion = z.enum(['EMITIDA', 'CONSUMIDA', 'VENCIDA', 'RECHAZADA']);
export type EstadoAprobacion = z.infer<typeof EstadoAprobacion>;

export const RegistroAprobacion = z.object({
  id: z.uuid(),
  accion: z.string(),
  recurso: z.string().nullable(),
  motivo: z.string().nullable(),
  solicitante: z.string(),
  aprobador: z.string(),
  terminal: z.string().nullable(),
  estado: EstadoAprobacion,
  emitidaEn: z.iso.datetime(),
  consumidaEn: z.iso.datetime().nullable(),
});
export type RegistroAprobacion = z.infer<typeof RegistroAprobacion>;

export const ListaAprobaciones = z.object({ elementos: z.array(RegistroAprobacion) });
export type ListaAprobaciones = z.infer<typeof ListaAprobaciones>;

export const FiltroAprobaciones = z.object({
  limite: z.coerce.number().int().min(1).max(200).default(50),
});