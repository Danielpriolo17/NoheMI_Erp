import { z } from 'zod';

const booleano = z.enum(['true', 'false']).transform((v) => v === 'true');

/** Variables de entorno validadas al arrancar: si falta algo, la API no inicia. */
export const EsquemaEntorno = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PUERTO: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().startsWith('postgresql://'),
  REDIS_URL: z.string().startsWith('redis'),
  ORIGENES_PERMITIDOS: z
    .string()
    .transform((v) => v.split(',').map((o) => o.trim()).filter(Boolean))
    .pipe(z.array(z.url()).min(1)),
  COOKIE_SEGURA: booleano.default(false),
  SESION_INACTIVIDAD_MIN: z.coerce.number().int().min(1).max(60).default(15),
  SESION_MAXIMA_HORAS: z.coerce.number().int().min(1).max(24).default(12),
    ZONA_HORARIA: z.string().default('America/Bogota'),
  /** 32 bytes en Base64: cifra en reposo los secretos TOTP de los supervisores (AES-256-GCM). */
  CLAVE_CIFRADO_SECRETOS: z
    .string()
    .refine((v) => Buffer.from(v, 'base64').length === 32, 'Debe ser Base64 de exactamente 32 bytes')
    .transform((v) => Buffer.from(v, 'base64')),
});

export type Entorno = z.infer<typeof EsquemaEntorno>;

export const ENTORNO = Symbol('ENTORNO');

export function cargarEntorno(fuente: NodeJS.ProcessEnv = process.env): Entorno {
  const r = EsquemaEntorno.safeParse(fuente);
  if (!r.success) {
    const faltantes = r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Configuración inválida: ${faltantes}`);
  }
  if (r.data.NODE_ENV === 'production' && !r.data.COOKIE_SEGURA) {
    throw new Error('En producción COOKIE_SEGURA debe ser true (HTTPS obligatorio, RNF-03)');
  }
  return r.data;
}