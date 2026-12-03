import type { PipeTransform } from '@nestjs/common';
import type { z } from 'zod';
import { ExcepcionValidacion } from '../errores/excepcion-dominio';

/** Valida y normaliza el cuerpo con un esquema Zod de @nohemi/contracts. */
export class ValidacionZod<S extends z.ZodType> implements PipeTransform<unknown, z.infer<S>> {
  constructor(private readonly esquema: S) {}

  transform(valor: unknown): z.infer<S> {
    const r = this.esquema.safeParse(valor);
    if (r.success) return r.data;
    throw new ExcepcionValidacion(r.error.issues.map((i) => ({ ruta: i.path.join('.') || '(raíz)', mensaje: i.message })));
  }
}