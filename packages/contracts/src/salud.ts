import { z } from 'zod';

export const SaludRespuesta = z.object({
  estado: z.enum(['ok', 'degradado']),
  servicio: z.literal('nohemi-api'),
  baseDatosMs: z.number().nullable(),
  redisMs: z.number().nullable(),
  instante: z.iso.datetime(),
});
export type SaludRespuesta = z.infer<typeof SaludRespuesta>;