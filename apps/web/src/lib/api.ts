import { ErrorRespuesta } from '@nohemi/contracts';
import type { z } from 'zod';

/** Error HTTP tipado según el contrato `ErrorRespuesta` de la API. */
export class ErrorApi extends Error {
  constructor(
    readonly estado: number,
    readonly codigo: string,
    mensaje: string,
    readonly detalle?: Readonly<Record<string, string | number | boolean | null>>,
    readonly campos?: readonly { ruta: string; mensaje: string }[],
  ) {
    super(mensaje);
    this.name = 'ErrorApi';
  }

  /** Mensaje de error del campo indicado (validación Zod del servidor). */
  campo(ruta: string): string | undefined {
    return this.campos?.find((c) => c.ruta === ruta)?.mensaje;
  }
}

/** Evento global: la sesión dejó de ser válida o requiere cambio de clave. */
export const EVENTO_SESION = 'nh:sesion';
const CODIGOS_SESION = new Set(['NO_AUTENTICADO', 'CAMBIO_CLAVE_REQUERIDO']);

type Metodo = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
interface Opciones {
  metodo?: Metodo;
  cuerpo?: unknown;
  signal?: AbortSignal;
}

/**
 * Cliente de la API NestJS. Mismo origen (/api/v1 vía proxy de Next.js) para que la
 * cookie httpOnly viaje sola. Con `esquema` valida la respuesta contra el contrato Zod.
 */
export async function api<S extends z.ZodType>(ruta: string, opciones: Opciones & { esquema: S }): Promise<z.infer<S>>;
export async function api(ruta: string, opciones?: Opciones): Promise<void>;
export async function api(ruta: string, opciones: Opciones & { esquema?: z.ZodType } = {}): Promise<unknown> {
  let respuesta: Response;
  try {
    respuesta = await fetch(`/api/v1${ruta}`, {
      method: opciones.metodo ?? 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      ...(opciones.signal ? { signal: opciones.signal } : {}),
      ...(opciones.cuerpo !== undefined
        ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(opciones.cuerpo) }
        : {}),
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    throw new ErrorApi(0, 'SIN_CONEXION', 'No hay conexión con el servidor');
  }

  if (!respuesta.ok) {
    const crudo: unknown = await respuesta.json().catch(() => null);
    const cuerpo = ErrorRespuesta.safeParse(crudo);
    const error = cuerpo.success
      ? new ErrorApi(respuesta.status, cuerpo.data.codigo, cuerpo.data.mensaje, cuerpo.data.detalle, cuerpo.data.campos)
      : new ErrorApi(respuesta.status, `HTTP_${respuesta.status}`, 'Respuesta inesperada del servidor');
    // Las rutas /auth/* gestionan su propio resultado; el resto notifica a SesionProvider
    if (CODIGOS_SESION.has(error.codigo) && !ruta.startsWith('/auth/')) {
      window.dispatchEvent(new CustomEvent(EVENTO_SESION, { detail: error.codigo }));
    }
    throw error;
  }

  if (respuesta.status === 204 || !opciones.esquema) return undefined;
  return opciones.esquema.parse(await respuesta.json());
}