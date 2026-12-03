import {
  andThen, combine, combineAll, ensure, err, fromPromise, fromThrowable, isErr, isOk, map, mapErr, match, ok, pipeAsync,
  type Result, tap, unwrap, unwrapOr,
} from './result';

const dividir = (a: number, b: number): Result<number, string> => (b === 0 ? err('division_por_cero') : ok(a / b));

describe('Result (ROP)', () => {
  it('map/mapErr/andThen siguen el riel correcto', () => {
    expect(map(ok(2), (x) => x * 3)).toEqual(ok(6));
    expect(map(err('e'), (x: number) => x * 3)).toEqual(err('e'));
    expect(mapErr(err('e'), (e) => e.toUpperCase())).toEqual(err('E'));
    expect(mapErr(ok(1), (e: string) => e.length)).toEqual(ok(1));
    expect(andThen(ok(10), (x) => dividir(x, 2))).toEqual(ok(5));
    expect(andThen(ok(10), (x) => dividir(x, 0))).toEqual(err('division_por_cero'));
    expect(andThen(err('previo'), (x: number) => dividir(x, 2))).toEqual(err('previo'));
  });

  it('guards, tap, unwrap, ensure y match', () => {
    const efectos: number[] = [];
    tap(ok(1), (v) => efectos.push(v));
    tap(err('x'), (v: number) => efectos.push(v));
    expect(efectos).toEqual([1]);
    expect(isOk(ok(1))).toBe(true);
    expect(isErr(err(1))).toBe(true);
    expect(unwrapOr(err('x'), 7)).toBe(7);
    expect(unwrapOr(ok(3), 7)).toBe(3);
    expect(unwrap(ok('v'))).toBe('v');
    expect(() => unwrap(err({ codigo: 'X' }))).toThrow('unwrap() sobre Err');
    expect(ensure(ok(5), (v) => v > 3, () => 'bajo')).toEqual(ok(5));
    expect(ensure(ok(1), (v) => v > 3, () => 'bajo')).toEqual(err('bajo'));
    expect(match(ok(2), { ok: (v) => `ok:${v}`, err: (e: string) => `err:${e}` })).toBe('ok:2');
    expect(match(err('x'), { ok: (v: number) => `ok:${v}`, err: (e) => `err:${e}` })).toBe('err:x');
  });

  it('combine devuelve el primer error; combineAll acumula todos', () => {
    expect(combine([ok(1), ok(2)])).toEqual(ok([1, 2]));
    expect(combine([ok(1), err('a'), err('b')])).toEqual(err('a'));
    expect(combineAll([ok(1), err('a'), err('b')])).toEqual(err(['a', 'b']));
    expect(combineAll([ok(1), ok(2)])).toEqual(ok([1, 2]));
  });

  it('fromThrowable / fromPromise capturan excepciones de terceros', async () => {
    expect(fromThrowable(() => JSON.parse('{"a":1}') as unknown, () => 'json')).toEqual(ok({ a: 1 }));
    expect(fromThrowable(() => JSON.parse('{'), () => 'json')).toEqual(err('json'));
    expect(await fromPromise(Promise.resolve(1), () => 'x')).toEqual(ok(1));
    expect(await fromPromise(Promise.reject(new Error('red')), () => 'red')).toEqual(err('red'));
  });

  it('pipeAsync se detiene en el primer fallo sin ejecutar pasos posteriores', async () => {
    const ejecutados: string[] = [];
    const r = await pipeAsync(
      ok(100),
      async (v: number) => { ejecutados.push('validar'); return ok(v * 2); },
      (v: number) => { ejecutados.push('autorizar'); return v > 150 ? err('requiere_aprobacion') : ok(v); },
      async (v: number) => { ejecutados.push('persistir'); return ok(String(v)); },
    );
    expect(r).toEqual(err('requiere_aprobacion'));
    expect(ejecutados).toEqual(['validar', 'autorizar']);
    const feliz = await pipeAsync(Promise.resolve(ok(1)), (v: number) => ok(v + 1), async (v: number) => ok(`#${v}`));
    expect(feliz).toEqual(ok('#2'));
    expect(await pipeAsync(err('inicio'))).toEqual(err('inicio'));
  });
});
