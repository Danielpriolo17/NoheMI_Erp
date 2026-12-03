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