import {
  type LineaConDiferencia, type LineaEvaluable, asignarMotivos, clasificarAbc, dentroDeTolerancia, describirAlcance, evaluarRonda, frecuencias, indiceExactitud,
  planAjustes, validarReconteo, validarRegistro, validarSeriesContadas,
} from './conteos';

const linea = (id: string, extra: Partial<LineaEvaluable> = {}): LineaEvaluable => ({
  id,
  sku: id,
  controlaSerie: false,
  tolerancia: '2',
  requiereReconteo: false,
  conteo1: null,
  teorico1: null,
  series1: [],
  seriesTeoricas1: [],
  conteo2: null,
  teorico2: null,
  series2: [],
  seriesTeoricas2: [],
  ...extra,
});

describe('Conteos cíclicos ABC (RF-11)', () => {
  it('clasifica por Pareto: A hasta el 80 %, B hasta el 95 %, sin valor es C', () => {
    const r = clasificarAbc([
      { productoId: 'p1', valor: '700' },
      { productoId: 'p2', valor: '150' },
      { productoId: 'p3', valor: '100' },
      { productoId: 'p4', valor: '50' },
      { productoId: 'p5', valor: '0' },
    ]);
    expect([...['p1', 'p2', 'p3', 'p4', 'p5'].map((p) => r.get(p))]).toEqual(['A', 'A', 'B', 'C', 'C']);
    expect(clasificarAbc([{ productoId: 'x', valor: '0' }]).get('x')).toBe('C');
  });

  it('lee la frecuencia por clase con valores predeterminados', () => {
    expect(frecuencias({ A: 15, B: 'x', C: 0 })).toEqual({ A: 15, B: 90, C: 180 });
    expect(frecuencias(null)).toEqual({ A: 30, B: 90, C: 180 });
  });

  it('valida lo contado: decimales, series por unidad y reconteo por otra persona', () => {
    const cable = { sku: 'CAB', decimales: 2, controlaSerie: false };
    const taladro = { sku: 'TAL', decimales: 0, controlaSerie: true };
    expect(validarRegistro(cable, '10.25', []).ok).toBe(true);
    expect(validarRegistro(cable, '10.255', []).ok).toBe(false);
    expect(validarRegistro(cable, '1', ['S1']).ok).toBe(false);
    expect(validarRegistro(taladro, '2', ['S1', 'S2']).ok).toBe(true);
    expect(validarRegistro(taladro, '2', ['S1', 'S1']).ok).toBe(false);
    expect(validarRegistro(taladro, '0', []).ok).toBe(true);
    const r = validarReconteo('u1', { sku: 'CAB', requiereReconteo: true, conteo1PorId: 'u1' });
    expect(!r.ok && r.error.codigo).toBe('SOD');
    expect(validarReconteo('u2', { sku: 'CAB', requiereReconteo: false, conteo1PorId: 'u1' }).ok).toBe(false);
    expect(validarReconteo('u2', { sku: 'CAB', requiereReconteo: true, conteo1PorId: 'u1' }).ok).toBe(true);
  });

  it('una serie encontrada no puede figurar en otra bodega ni vendida', () => {
    const conocidas = new Map([
      ['S1', { numero: 'S1', estado: 'EN_STOCK', bodegaId: 'B1' }],
      ['S2', { numero: 'S2', estado: 'EN_STOCK', bodegaId: 'B2' }],
      ['S3', { numero: 'S3', estado: 'VENDIDA', bodegaId: null }],
      ['S4', { numero: 'S4', estado: 'DADA_DE_BAJA', bodegaId: null }],
    ]);
    expect(validarSeriesContadas('TAL', ['S1', 'S4', 'NUEVA'], conocidas, 'B1').ok).toBe(true);
    expect(validarSeriesContadas('TAL', ['S2'], conocidas, 'B1').ok).toBe(false);
    expect(validarSeriesContadas('TAL', ['S3'], conocidas, 'B1').ok).toBe(false);
  });

  it('tolerancia: porcentaje del teórico; con teórico cero o con series, cualquier diferencia la excede', () => {
    expect(dentroDeTolerancia('98', '100', '2')).toBe(true);
    expect(dentroDeTolerancia('97.9', '100', '2')).toBe(false);
    expect(dentroDeTolerancia('1', '0', '50')).toBe(false);
    expect(dentroDeTolerancia('5', '5', '0')).toBe(true);
    expect(dentroDeTolerancia('2', '2', '10', { faltantes: ['A'], sobrantes: ['B'] })).toBe(false);
  });

  it('ronda 1: exige todo contado y manda a reconteo lo que excede la tolerancia', () => {
    expect(evaluarRonda(1, [linea('a', { conteo1: '1', teorico1: '1' }), linea('b')]).ok).toBe(false);
    const r = evaluarRonda(1, [
      linea('a', { conteo1: '99', teorico1: '100' }),
      linea('b', { conteo1: '80', teorico1: '100' }),
      linea('c', { controlaSerie: true, conteo1: '2', teorico1: '2', series1: ['S1', 'S9'], seriesTeoricas1: ['S1', 'S2'] }),
    ]);
    if (!r.ok) throw new Error(r.error.mensaje);
    expect(r.value.estado).toBe('EN_RECONTEO');
    expect(r.value.aReconteo).toBe(2);
    expect(r.value.evaluaciones[0]).toMatchObject({ requiereReconteo: false, diferenciaFinal: '-1', exacta: true });
    expect(r.value.evaluaciones[1]).toMatchObject({ requiereReconteo: true, diferenciaFinal: null, exacta: null });

    const limpio = evaluarRonda(1, [linea('a', { conteo1: '100', teorico1: '100' })]);
    expect(limpio.ok && limpio.value.estado).toBe('PENDIENTE_APROBACION');
  });

  it('ronda 2: el reconteo es el conteo final de las líneas marcadas', () => {
    const base = { requiereReconteo: true, conteo1: '80', teorico1: '100' };
    expect(evaluarRonda(2, [linea('b', base)]).ok).toBe(false);
    const r = evaluarRonda(2, [
      linea('a', { conteo1: '100', teorico1: '100' }),
      linea('b', { ...base, conteo2: '85', teorico2: '100' }),
      linea('c', { controlaSerie: true, tolerancia: '0', requiereReconteo: true, conteo1: '2', teorico1: '2', conteo2: '2', teorico2: '2', series2: ['S1', 'S9'], seriesTeoricas2: ['S1', 'S2'] }),
    ]);
    if (!r.ok) throw new Error(r.error.mensaje);
    expect(r.value.estado).toBe('PENDIENTE_APROBACION');
    expect(r.value.evaluaciones).toHaveLength(2);
    expect(r.value.evaluaciones[0]).toMatchObject({ lineaId: 'b', diferenciaFinal: '-15', exacta: false });
    expect(r.value.evaluaciones[1]).toMatchObject({ lineaId: 'c', diferenciaFinal: '0', exacta: false, seriesFaltantes: ['S2'], seriesSobrantes: ['S9'] });
  });

  const dif = (id: string, diferencia: string, extra: Partial<LineaConDiferencia> = {}): LineaConDiferencia => ({
    id,
    productoId: `p-${id}`,
    sku: id.toUpperCase(),
    controlaSerie: false,
    diferencia,
    seriesFaltantes: [],
    seriesSobrantes: [],
    cpp: '1000',
    ...extra,
  });

  it('motivos: el faltante lo exige, el sobrante es error de digitación, sin diferencia no lleva', () => {
    const lineas = [dif('a', '-3'), dif('b', '2'), dif('c', '0')];
    expect(asignarMotivos(lineas, new Map()).ok).toBe(false);
    expect(asignarMotivos(lineas, new Map([['a', 'ROBO'], ['b', 'MERMA']])).ok).toBe(false);
    expect(asignarMotivos(lineas, new Map([['a', 'ROBO'], ['c', 'MERMA']])).ok).toBe(false);
    const r = asignarMotivos(lineas, new Map([['a', 'ROBO']]));
    expect(r.ok && [...r.value.values()]).toEqual(['ROBO', 'ERROR_DIGITACION', null]);
  });

  it('agrupa un ajuste por motivo; con serie salen las faltantes y entran las sobrantes', () => {
    const lineas = [
      dif('a', '-3'),
      dif('b', '2'),
      dif('s', '0', { controlaSerie: true, seriesFaltantes: ['S2'], seriesSobrantes: ['S9'] }),
      dif('n', '1', { cpp: '0' }),
    ];
    const motivos = new Map<string, 'ROBO' | 'ERROR_DIGITACION' | 'MERMA' | 'ROTURA' | null>([
      ['a', 'ROBO'],
      ['b', 'ERROR_DIGITACION'],
      ['s', 'ROTURA'],
      ['n', 'ERROR_DIGITACION'],
    ]);
    expect(planAjustes(lineas, motivos, new Map()).ok).toBe(false);
    expect(planAjustes(lineas, motivos, new Map([['p-n', '500'], ['p-a', '1']])).ok).toBe(false);
    const r = planAjustes(lineas, motivos, new Map([['p-n', '500']]));
    if (!r.ok) throw new Error(r.error.mensaje);
    expect(r.value.get('ROBO')).toEqual([{ conteoLineaId: 'a', productoId: 'p-a', cantidadBase: '-3', series: [] }]);
    expect(r.value.get('ROTURA')).toEqual([{ conteoLineaId: 's', productoId: 'p-s', cantidadBase: '-1', series: ['S2'] }]);
    expect(r.value.get('ERROR_DIGITACION')?.map((l) => [l.productoId, l.cantidadBase, l.costoUnitario])).toEqual([
      ['p-b', '2', undefined],
      ['p-s', '1', undefined],
      ['p-n', '1', '500'],
    ]);
  });

  it('IRA y descripción del alcance', () => {
    expect(indiceExactitud([{ exacta: true }, { exacta: false }, { exacta: true }, { exacta: null }])).toEqual({ lineas: 3, exactas: 2, ira: '66.67' });
    expect(indiceExactitud([]).ira).toBeNull();
    expect(describirAlcance({ urgente: false, clases: ['A'], categorias: ['Cables'], pasillos: ['P03'], productos: 0, soloVencidos: true })).toBe('Clase A · Cables · Pasillo P03 · según frecuencia');
    expect(describirAlcance({ urgente: true, clases: [], categorias: [], pasillos: [], productos: 1, soloVencidos: false })).toBe('Urgente · 1 producto puntual');
    expect(describirAlcance({ urgente: false, clases: [], categorias: [], pasillos: [], productos: 0, soloVencidos: false })).toBe('Toda la bodega');
  });
});