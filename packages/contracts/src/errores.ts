import { z } from 'zod';

/** Cuerpo uniforme de error de la API. Nunca incluye trazas ni datos de filas. */
export const ErrorRespuesta = z.object({
  codigo: z.string(),
  mensaje: z.string(),
  detalle: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).optional(),
  campos: z.array(z.object({ ruta: z.string(), mensaje: z.string() })).optional(),
  solicitudId: z.string(),
});
export type ErrorRespuesta = z.infer<typeof ErrorRespuesta>;