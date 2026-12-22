import { dec } from '@nohemi/domain-core';
import { type EntradaLiquidacion, descuentoLibre, descuentoPorVolumen, liquidar, margenSobreCosto, precioMasivo, precioMinimo, redondearConIva } from './precios';

const base: EntradaLiquidacion = {
  sku: 'CEM',
  precioLista: '30000',
  factor: '1',
  cantidad: '10',
  ivaPct: '19',
  cpp: '25000',
  margenMinimoPct: '10',
  descuentoVolumenPct: '0',
  descuentoManualPct: '0',
  descuentoLibrePct: '5',
};

describe('Motor de precios (RF-12)', () => {
  it('elige la escala más específica y su tramo más alto alcanzado', () => {
    const escalas = [
      { productoId: null, categoriaId: null, cantidadMinimaBase: '10', descuentoPct: '1' },
      { productoId: null, categoriaId: 'padre', cantidadMinimaBase: '50', descuentoPct: '3' },
      { productoId: null, categoriaId: 'padre', cantidadMinimaBase: '100', descuentoPct: '5' },
      { productoId: 'p2', categoriaId: null, cantidadMinimaBase: '500', descuentoPct: '8' },
    ];
    expect(descuentoPorVolumen(escalas, 'p1', ['hija', 'padre'], '120')).toBe('5');
    expect(descuentoPorVolumen(escalas, 'p1', ['hija', 'padre'], '60')).toBe('3');
    expect(descuentoPorVolumen(escalas, 'p1', ['hija', 'padre'], '20')).toBe('0');
    expect(descuentoPorVolumen(escalas, 'p1', ['otra'], '20')).toBe('1');
    // La escala propia del producto reemplaza a la de su categoría aunque no se alcance
    expect(descuentoPorVolumen(escalas, 'p2', ['padre'], '120')).toBe('0');
    expect(descuentoPorVolumen([], 'p1', [], '999')).toBe('0');
  });

  it('calcula el piso por margen y el margen sobre el costo', () => {
    expect(precioMinimo('25000', '1', '10')).toBe('27500');
    expect(precioMinimo('250', '100', '20')).toBe('30000');
    expect(precioMinimo('0', '1', '10')).toBeNull();
    expect(margenSobreCosto('30000', '25000', '1')).toBe('20.00');
    expect(margenSobreCosto('30000', '0', '1')).toBeNull();
  });

  it('liquida con IVA, descuento por volumen y manual dentro del margen', () => {
    const r = liquidar({ ...base, descuentoVolumenPct: '3', descuentoManualPct: '2' });
    if (!r.ok) throw new Error(r.error.mensaje);
    expect(r.value).toMatchObject({
      precioUnitario: '28518',
      subtotal: '285180.00',
      iva: '54184.20',
      total: '339364.20',
      estadoMargen: 'OK',
      descuentoMaximoPct: '5.49',
      requiereAutorizacion: false,
    });
    expect(liquidar({ ...base, descuentoManualPct: '6' }).ok && liquidar({ ...base, descuentoManualPct: '6' })).toMatchObject({ value: { requiereAutorizacion: true } });
  });

  it('recorta el descuento por volumen al piso y bloquea el descuento manual que lo rompe', () => {
    const r = liquidar({ ...base, descuentoVolumenPct: '15' });
    expect(r.ok && [r.value.descuentoVolumenPct, r.value.estadoMargen, r.value.precioUnitario, r.value.descuentoMaximoPct]).toEqual(['8.33', 'LIMITADO', '27501', '0.00']);
    const m = liquidar({ ...base, descuentoManualPct: '9' });
    expect(!m.ok && [m.error.codigo, m.error.detalle]).toEqual(['MARGEN_MINIMO', { descuentoMaximoPct: '8.33' }]);
    expect(!liquidar({ ...base, precioLista: '27000' }).ok).toBe(true);
    const sinPrecio = liquidar({ ...base, precioLista: null });
    expect(!sinPrecio.ok && sinPrecio.error.codigo).toBe('SIN_PRECIO');
    const sinCosto = liquidar({ ...base, cpp: '0', descuentoManualPct: '50' });
    expect(sinCosto.ok && [sinCosto.value.estadoMargen, sinCosto.value.descuentoMaximoPct, sinCosto.value.precioUnitario]).toEqual(['SIN_COSTO', null, '15000']);
  });

  it('redondea el precio con IVA y ajusta masivamente', () => {
    expect(redondearConIva(dec('10000'), '19', '50')).toBe('10000');
    expect(redondearConIva(dec('10010'), '19', '100')).toBe('10000');
    expect(redondearConIva(dec('10042'), '19', '0')).toBe('10042');
    const fila = { productoUnidadId: 'x', factor: '1', ivaPct: '19', cpp: '8000', margenMinimoPct: '10', precioActual: '10000', precioOrigen: '12000' };
    expect(precioMasivo(fila, { modo: 'PORCENTAJE', porcentaje: '10', redondeo: '50' })).toBe('11008.403361');
    expect(precioMasivo({ ...fila, precioActual: null }, { modo: 'PORCENTAJE', porcentaje: '10', redondeo: '50' })).toBeNull();
    expect(precioMasivo(fila, { modo: 'COPIA_LISTA', porcentaje: '-10', sobrescribir: false, redondeo: '0' })).toBeNull();
    expect(precioMasivo(fila, { modo: 'COPIA_LISTA', porcentaje: '-10', sobrescribir: true, redondeo: '0' })).toBe('10800');
    expect(precioMasivo({ ...fila, precioActual: null }, { modo: 'POR_MARGEN', margenPct: '25', sobrescribir: false, redondeo: '0' })).toBe('10000');
    expect(precioMasivo({ ...fila, cpp: '0', precioActual: null }, { modo: 'POR_MARGEN', margenPct: '25', sobrescribir: false, redondeo: '0' })).toBeNull();
    expect([descuentoLibre(8), descuentoLibre('x'), descuentoLibre('3')]).toEqual(['8.00', '5.00', '3.00']);
  });
});