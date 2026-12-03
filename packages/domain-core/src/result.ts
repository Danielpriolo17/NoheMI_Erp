/**
 * Railway Oriented Programming (ROP).
 * Los casos de uso críticos encadenan pasos que devuelven Result<T, E> en lugar
 * de lanzar excepciones: el "riel de éxito" continúa y el primer error desvía
 * la ejecución al "riel de fallo" sin ejecutar los pasos siguientes.
 */

export type Ok<T> = { readonly ok: true; readonly value: T };
export type Err<E> = { readonly ok: false; readonly error: E };
export type Result<T, E> = Ok<T> | Err<E>;

export const ok = <T>(value: T): Ok<T> => ({ ok: true, value });
export const err = <E>(error: E): Err<E> => ({ ok: false, error });

export const isOk = <T, E>(r: Result<T, E>): r is Ok<T> => r.ok;
export const isErr = <T, E>(r: Result<T, E>): r is Err<E> => !r.ok;

/** Transforma el valor de éxito. */
export function map<T, U, E>(r: Result<T, E>, fn: (v: T) => U): Result<U, E> {
  return r.ok ? ok(fn(r.value)) : r;
}

/** Transforma el error. */
export function mapErr<T, E, F>(r: Result<T, E>, fn: (e: E) => F): Result<T, F> {
  return r.ok ? r : err(fn(r.error));
}

/** Encadena un paso que también puede fallar (bind / flatMap). */
export function andThen<T, U, E, F>(r: Result<T, E>, fn: (v: T) => Result<U, F>): Result<U, E | F> {
  return r.ok ? fn(r.value) : r;
}

/** Efecto lateral sobre el éxito sin alterar el resultado. */
export function tap<T, E>(r: Result<T, E>, fn: (v: T) => void): Result<T, E> {
  if (r.ok) fn(r.value);
  return r;
}

/** Desenvuelve o devuelve un valor por defecto. */
export function unwrapOr<T, E>(r: Result<T, E>, fallback: T): T {
  return r.ok ? r.value : fallback;
}

/** Desenvuelve o lanza: SOLO para pruebas y bordes del sistema. */
export function unwrap<T, E>(r: Result<T, E>): T {
  if (r.ok) return r.value;
  throw new Error(`unwrap() sobre Err: ${JSON.stringify(r.error)}`);
}

/** Valida una condición dentro de un riel. */
export function ensure<T, E>(r: Result<T, E>, predicate: (v: T) => boolean, onFail: (v: T) => E): Result<T, E> {
  return r.ok && !predicate(r.value) ? err(onFail(r.value)) : r;
}

/** Combina resultados: éxito con todos los valores o el PRIMER error. */
export function combine<T, E>(results: readonly Result<T, E>[]): Result<T[], E> {
  const values: T[] = [];
  for (const r of results) {
    if (!r.ok) return r;
    values.push(r.value);
  }
  return ok(values);
}

/** Combina acumulando TODOS los errores (validación de formularios/lotes). */
export function combineAll<T, E>(results: readonly Result<T, E>[]): Result<T[], E[]> {
  const values: T[] = [];
  const errors: E[] = [];
  for (const r of results) {
    if (r.ok) values.push(r.value);
    else errors.push(r.error);
  }
  return errors.length ? err(errors) : ok(values);
}

/** Envuelve código que puede lanzar (librerías de terceros) en un Result. */
export function fromThrowable<T, E>(fn: () => T, onThrow: (e: unknown) => E): Result<T, E> {
  try {
    return ok(fn());
  } catch (e) {
    return err(onThrow(e));
  }
}

export type AsyncResult<T, E> = Promise<Result<T, E>>;

type Step<A, B, E> = (v: A) => Result<B, E> | AsyncResult<B, E>;

/**
 * Pipeline asíncrono tipado: cada paso recibe el valor del anterior y se detiene
 * en el primer Err. Pensado para casos de uso: validar → autorizar → bloquear → persistir.
 */
export function pipeAsync<A, E>(initial: Result<A, E> | AsyncResult<A, E>): AsyncResult<A, E>;
export function pipeAsync<A, B, E>(initial: Result<A, E> | AsyncResult<A, E>, s1: Step<A, B, E>): AsyncResult<B, E>;
export function pipeAsync<A, B, C, E>(initial: Result<A, E> | AsyncResult<A, E>, s1: Step<A, B, E>, s2: Step<B, C, E>): AsyncResult<C, E>;
export function pipeAsync<A, B, C, D, E>(
  initial: Result<A, E> | AsyncResult<A, E>, s1: Step<A, B, E>, s2: Step<B, C, E>, s3: Step<C, D, E>,
): AsyncResult<D, E>;
export function pipeAsync<A, B, C, D, F, E>(
  initial: Result<A, E> | AsyncResult<A, E>, s1: Step<A, B, E>, s2: Step<B, C, E>, s3: Step<C, D, E>, s4: Step<D, F, E>,
): AsyncResult<F, E>;
export function pipeAsync<A, B, C, D, F, G, E>(
  initial: Result<A, E> | AsyncResult<A, E>, s1: Step<A, B, E>, s2: Step<B, C, E>, s3: Step<C, D, E>, s4: Step<D, F, E>,
  s5: Step<F, G, E>,
): AsyncResult<G, E>;
export function pipeAsync<A, B, C, D, F, G, H, E>(
  initial: Result<A, E> | AsyncResult<A, E>, s1: Step<A, B, E>, s2: Step<B, C, E>, s3: Step<C, D, E>, s4: Step<D, F, E>,
  s5: Step<F, G, E>, s6: Step<G, H, E>,
): AsyncResult<H, E>;
export async function pipeAsync<E>(
  initial: Result<unknown, E> | AsyncResult<unknown, E>,
  ...steps: Array<Step<unknown, unknown, E>>
): AsyncResult<unknown, E> {
  let current: Result<unknown, E> = await initial;
  for (const step of steps) {
    if (!current.ok) return current;
    current = await step(current.value);
  }
  return current;
}

/** Envuelve una promesa que puede rechazar. */
export async function fromPromise<T, E>(p: Promise<T>, onReject: (e: unknown) => E): AsyncResult<T, E> {
  try {
    return ok(await p);
  } catch (e) {
    return err(onReject(e));
  }
}

/** Pattern matching exhaustivo sobre Result. */
export function match<T, E, R>(r: Result<T, E>, handlers: { ok: (v: T) => R; err: (e: E) => R }): R {
  return r.ok ? handlers.ok(r.value) : handlers.err(r.error);
}
