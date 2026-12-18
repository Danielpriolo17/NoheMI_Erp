import { z } from 'zod';

/** POST /api/v1/auth/login */
export const LoginSolicitud = z.object({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .min(3, 'Usuario demasiado corto')
    .max(60)
    .regex(/^[a-z0-9._-]+$/, 'Solo letras, números, punto, guion y guion bajo'),
  password: z.string().min(1, 'Ingrese la contraseña').max(256),
  /** Código de la terminal desde la que se inicia sesión (POS, colector, móvil). */
  terminal: z.string().trim().max(30).optional(),
});
export type LoginSolicitud = z.infer<typeof LoginSolicitud>;

export const AlcancePermiso = z.enum(['PROPIO', 'SUCURSAL', 'GLOBAL']);
export type AlcancePermiso = z.infer<typeof AlcancePermiso>;

/** Vista pública de la sesión (nunca incluye el token). */
export const SesionRespuesta = z.object({
  usuario: z.object({
    id: z.uuid(),
    username: z.string(),
    nombre: z.string(),
    esSupervisor: z.boolean(),
    debeCambiarClave: z.boolean(),
  }),
  roles: z.array(z.string()),
  permisos: z.record(z.string(), AlcancePermiso),
  capacidades: z.array(z.string()),
  sucursales: z.array(z.uuid()),
  terminal: z.object({ id: z.uuid(), codigo: z.string() }).nullable(),
  inactividadSegundos: z.number().int().positive(),
  expiraAbsolutaEn: z.iso.datetime(),
});
export type SesionRespuesta = z.infer<typeof SesionRespuesta>;

/** Política de contraseñas (RNF-03): longitud ≥ 12, al menos 3 de 4 tipos de carácter. */
export const ClaveSegura = z
  .string()
  .min(12, 'Mínimo 12 caracteres')
  .max(128, 'Máximo 128 caracteres')
  .refine(
    (v) => [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(v)).length >= 3,
    'Combine al menos 3 de: minúsculas, mayúsculas, números y símbolos',
  );

/** POST /api/v1/auth/cambiar-clave */
export const CambioClaveSolicitud = z
  .object({
    actual: z.string().min(1, 'Ingrese la contraseña actual').max(256),
    nueva: ClaveSegura,
    confirmacion: z.string(),
  })
  .refine((d) => d.nueva === d.confirmacion, { path: ['confirmacion'], message: 'La confirmación no coincide' })
  .refine((d) => d.nueva !== d.actual, { path: ['nueva'], message: 'La nueva contraseña debe ser distinta de la actual' });
export type CambioClaveSolicitud = z.infer<typeof CambioClaveSolicitud>;