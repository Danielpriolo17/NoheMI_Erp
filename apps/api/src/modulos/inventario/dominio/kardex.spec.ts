import { costosDeAprobacion, type ContextoPropuesta, type ProductoAjustable, tipoKardexAjuste, validarPropuesta } from './ajustes';
import { aplicarMovimiento, equivalencias, valorizar } from './kardex';

const valor = <T>(r: { ok: true; value: T } | { ok: false; error: unknown }): T => {
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
};
const codigo = (r: { ok: boolean; error?: { codigo: string } }) => (r.ok ? 'OK' : r.error?.codigo);

describe('Motor de Kardex con CPP (RF-09)', () => {
  const saldo0 = (fisico: string, disponible = fisico, extra = {}) => ({ fisico, disponible, reservado: '0', custodia: '0', bloqueadoVenta: false, ...extra });
  const vacio = saldo0('0');
  const producto = (cpp: string, existenciaTotal: string) => ({ sku: 'CAB-312', cpp, existenciaTotal });

  it('la primera entrada fija el CPP y las siguientes lo promedian', () => {
    const r1 = valor(aplicarMovimiento(vacio, producto('0', '0'), { naturaleza: 'ENTRADA', cantidad: '1000', costoUnitario: '2500' } as Parameters<typeof aplicarMovimiento>[2]));
    expect(r1).toMatchObject({ saldoAnterior: '0', saldoNuevo: '1000', cppNuevo: '2500', costoTotal: '2500000' });
    // 1.000 m a $2.500 + 500 m a $2.800 → (2.500.000 + 1.400.000) / 1.500 = 2.600
    const r2 = valor(aplicarMovimiento(saldo0('1000'), producto('2500', '1000'), { naturaleza: 'ENTRADA', cantidad: '500', costoUnitario: '2800' } as Parameters<typeof aplicarMovimiento>[2]));
    expect(r2).toMatchObject({ saldoNuevo: '1500', cppAnterior: '2500', cppNuevo: '2600', costoTotal: '1400000', existenciaTotalNueva: '1500' });
    // Con existencias en otra bodega, el CPP usa el total de la empresa
    const solicitudR3 = { naturaleza: 'ENTRADA' as const, cantidad: '3', costoUnitario: '1000' } as Parameters<typeof aplicarMovimiento>[2];
    const r3 = valor(aplicarMovimiento(vacio, producto('2600', '1500'), solicitudR3));
    expect(r3.cppNuevo).toBe('2596.806387');
  });

  it('las salidas se valoran al CPP y nunca dejan negativo el disponible (CB-02)', () => {
    // 100 físicos: 80 disponibles, 5 reservados y 15 en custodia (vendidos, sin retirar)
    const saldo = saldo0('100', '80', { reservado: '5', custodia: '15' });
    expect(valor(aplicarMovimiento(saldo, producto('2600', '85'), { naturaleza: 'SALIDA', cantidad: '15.5' }))).toMatchObject({
      saldoAnterior: '85',
      saldoNuevo: '69.5',
      saldo: { fisico: '84.5', disponible: '64.5', reservado: '5', custodia: '15' },
      costoUnitario: '2600',
      costoTotal: '40300',
      cppNuevo: '2600',
    });
    const sin = aplicarMovimiento(saldo, producto('2600', '85'), { naturaleza: 'SALIDA', cantidad: '80.0001' });
    expect(sin.ok ? null : sin.error).toMatchObject({ codigo: 'STOCK_INSUFICIENTE', detalle: { disponible: '80', solicitado: '80.0001' } });
    expect(codigo(aplicarMovimiento(saldo, producto('1', '1'), { naturaleza: 'SALIDA', cantidad: '0' }))).toBe('VALIDACION');
    expect(codigo(aplicarMovimiento(saldo, producto('1', '1'), { naturaleza: 'SALIDA', cantidad: '1.00001' }))).toBe('DECIMALES_NO_PERMITIDOS');
    expect(codigo(aplicarMovimiento(saldo, producto('1', '1'), { naturaleza: 'ENTRADA', cantidad: '-1' }))).toBe('VALIDACION');
      });

  it('la venta pasa lo facturado a custodia: baja la existencia propia, no el físico (RF-14)', () => {
    const saldo = saldo0('100', '80', { reservado: '5', custodia: '15' });
    expect(valor(aplicarMovimiento(saldo, producto('2600', '85'), { naturaleza: 'SALIDA', cantidad: '30', aCustodia: true }))).toMatchObject({
      saldoAnterior: '85',
      saldoNuevo: '55',
      saldo: { fisico: '100', disponible: '50', reservado: '5', custodia: '45' },
      costoTotal: '78000',
      existenciaTotalNueva: '55',
    });
    const corto = aplicarMovimiento(saldo, producto('2600', '85'), { naturaleza: 'SALIDA', cantidad: '81', aCustodia: true });
    expect(corto.ok ? null : corto.error).toMatchObject({ codigo: 'STOCK_INSUFICIENTE', detalle: { sku: 'CAB-312', disponible: '80', solicitado: '81' } });
    expect(codigo(aplicarMovimiento({ ...saldo, bloqueadoVenta: true }, producto('1', '1'), { naturaleza: 'SALIDA', cantidad: '1', aCustodia: true }))).toBe('SKU_BLOQUEADO');
  });

  it('una entrada sin costo se valora al CPP vigente', () => {
    expect(valor(aplicarMovimiento(vacio, producto('1200', '10'), { naturaleza: 'ENTRADA', cantidad: '2' }))).toMatchObject({ costoUnitario: '1200', cppNuevo: '1200' });
  });

  it('expresa el saldo en empaques equivalentes (RF-06)', () => {
    const p = [{ codigo: 'M', factor: '1' }, { codigo: 'ROLLO', factor: '100' }, { codigo: 'CM', factor: '0.01' }];
    expect(equivalencias('1250', 'M', p)).toBe('12 ROLLO + 50 M');
    expect(equivalencias('1200', 'M', p)).toBe('12 ROLLO');
    expect(equivalencias('15.5', 'M', p)).toBe('15,5 M');
    expect(equivalencias('0', 'M', p)).toBe('0 M');
    expect(equivalencias('1137', 'UND', [{ codigo: 'CAJA', factor: '500' }, { codigo: 'PAQ', factor: '100' }])).toBe('2 CAJA + 1 PAQ + 37 UND');
    expect(valorizar('15.5', '2596.806387')).toBe('40250.5');
  });
});

describe('Ajustes de inventario (RF-11)', () => {
  const prod = (id: string, extra: Partial<ProductoAjustable> = {}): ProductoAjustable => ({
    id, sku: id.toUpperCase(), estado: 'ACTIVO', esKit: false, controlaSerie: false, decimales: 2, conMovimientos: false, ...extra,
  });
  const ctx: ContextoPropuesta = {
    bodegaId: 'b1',
    productos: new Map([
      ['cable', prod('cable')],
      ['taladro', prod('taladro', { controlaSerie: true, decimales: 0 })],
      ['kit', prod('kit', { esKit: true })],
      ['viejo', prod('viejo', { estado: 'INACTIVO' })],
      ['usado', prod('usado', { conMovimientos: true })],
    ]),
    series: new Map([
      ['taladro|S1', { productoId: 'taladro', numero: 'S1', estado: 'EN_STOCK', bodegaId: 'b1' }],
      ['taladro|S2', { productoId: 'taladro', numero: 'S2', estado: 'VENDIDA', bodegaId: null }],
      ['taladro|S3', { productoId: 'taladro', numero: 'S3', estado: 'EN_STOCK', bodegaId: 'otra' }],
    ]),
  };
  const linea = (productoId: string, cantidadBase: string, extra: { costoUnitario?: string | null; series?: string[] } = {}) => ({
    productoId, cantidadBase, costoUnitario: extra.costoUnitario ?? null, series: extra.series ?? [],
  });
  const msj = (r: ReturnType<typeof validarPropuesta>) => (r.ok ? 'OK' : r.error.mensaje);

  it('valida sentido por motivo, decimales, kits, repetidos e inventario inicial', () => {
    expect(msj(validarPropuesta('INVENTARIO_INICIAL', [linea('cable', '150.5', { costoUnitario: '2500' })], ctx))).toBe('OK');
    expect(msj(validarPropuesta('INVENTARIO_INICIAL', [linea('cable', '-1')], ctx))).toContain('solo admite entradas');
    expect(msj(validarPropuesta('ROBO', [linea('cable', '2')], ctx))).toContain('solo admite salidas');
    expect(msj(validarPropuesta('ERROR_DIGITACION', [linea('cable', '2'), linea('usado', '-1')], ctx))).toBe('OK');
    expect(msj(validarPropuesta('INVENTARIO_INICIAL', [linea('usado', '1', { costoUnitario: '1' })], ctx))).toContain('ya tiene movimientos');
    expect(msj(validarPropuesta('MERMA', [linea('cable', '-1.234')], ctx))).toContain('hasta 2 decimales');
    expect(msj(validarPropuesta('MERMA', [linea('kit', '-1')], ctx))).toContain('es un kit');
    expect(msj(validarPropuesta('MERMA', [linea('viejo', '-1')], ctx))).toContain('inactivo');
    expect(msj(validarPropuesta('MERMA', [linea('cable', '-1'), linea('cable', '-2')], ctx))).toContain('repetido');
    expect(msj(validarPropuesta('MERMA', [linea('cable', '-1', { costoUnitario: '5' })], ctx))).toContain('costo promedio');
    expect(codigo(validarPropuesta('MERMA', [linea('nada', '-1')], ctx))).toBe('NO_ENCONTRADO');
  });

  it('exige un número de serie por unidad, sin repetir y en la bodega correcta', () => {
    expect(msj(validarPropuesta('INVENTARIO_INICIAL', [linea('taladro', '2', { costoUnitario: '1', series: ['S9', 'S8'] })], ctx))).toBe('OK');
    expect(msj(validarPropuesta('INVENTARIO_INICIAL', [linea('taladro', '2', { series: ['S9'] })], ctx))).toContain('un número por unidad');
    expect(msj(validarPropuesta('INVENTARIO_INICIAL', [linea('taladro', '2', { series: ['S9', 'S9'] })], ctx))).toContain('repetidos');
    expect(msj(validarPropuesta('INVENTARIO_INICIAL', [linea('taladro', '1', { series: ['S1'] })], ctx))).toContain('ya está en inventario');
    expect(msj(validarPropuesta('INVENTARIO_INICIAL', [linea('taladro', '1', { series: ['S2'] })], ctx))).toContain('figura vendida');
    expect(msj(validarPropuesta('ROBO', [linea('taladro', '-1', { series: ['S1'] })], ctx))).toBe('OK');
    expect(msj(validarPropuesta('ROBO', [linea('taladro', '-1', { series: ['S3'] })], ctx))).toContain('no está en el inventario de esta bodega');
    expect(msj(validarPropuesta('MERMA', [linea('cable', '-1', { series: ['X'] })], ctx))).toContain('no controla');
  });

  it('decide los costos al aprobar y el tipo de movimiento', () => {
    const l = (productoId: string, cantidadBase: string, costoUnitario: string | null, cpp: string) => ({ ...linea(productoId, cantidadBase, { costoUnitario }), sku: productoId.toUpperCase(), cpp });
    const r = costosDeAprobacion('ERROR_DIGITACION', [l('a', '5', null, '1200'), l('b', '-2', null, '50'), l('c', '1', '900', '0')], new Map([['a', '1300']]));
    expect(r.ok && Object.fromEntries(r.value)).toEqual({ a: '1300', b: undefined, c: '900' });
    expect(codigo(costosDeAprobacion('ERROR_DIGITACION', [l('a', '5', null, '0')], new Map()))).toBe('VALIDACION');
    expect(codigo(costosDeAprobacion('INVENTARIO_INICIAL', [l('a', '5', null, '1200')], new Map()))).toBe('VALIDACION');
    expect(tipoKardexAjuste('ROTURA', 'SALIDA')).toBe('SALIDA_AVERIA');
    expect(tipoKardexAjuste('ROBO', 'SALIDA')).toBe('SALIDA_AJUSTE');
    expect(tipoKardexAjuste('ERROR_DIGITACION', 'ENTRADA')).toBe('ENTRADA_AJUSTE');
  });
});