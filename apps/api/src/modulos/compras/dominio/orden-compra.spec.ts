import { avanceRecepcion, cantidadBase, totalesOrden, validarAnulacion, validarAprobacion, validarCierre, validarEdicion, valorarLinea } from './orden-compra';

describe('Orden de compra (RF-08)', () => {
  it('valora la línea con descuento pactado e IVA redondeados por línea', () => {
    const v = valorarLinea({ cantidad: '3', costoUnitario: '185000.333333', descuentoPct: '5', tarifaPct: '19' });
    expect(v.bruto.toString()).toBe('555001');
    expect(v.descuento.toString()).toBe('27750.05');
    expect(v.subtotal.toString()).toBe('527250.95');
    expect(v.impuesto.toString()).toBe('100177.68');
    expect(v.total.toString()).toBe('627428.63');
    expect(valorarLinea({ cantidad: '2', costoUnitario: '1000', descuentoPct: '0', tarifaPct: null }).impuesto.toString()).toBe('0');
  });

  it('suma los totales de la orden', () => {
    const t = totalesOrden([
      { cantidad: '3', costoUnitario: '185000.333333', descuentoPct: '5', tarifaPct: '19' },
      { cantidad: '10', costoUnitario: '2500', descuentoPct: '0', tarifaPct: '0' },
    ]);
    expect([t.subtotal.toString(), t.impuestos.toString(), t.total.toString()]).toEqual(['552250.95', '100177.68', '652428.63']);
  });

  it('lleva la cantidad a la unidad base respetando sus decimales', () => {
    expect(cantidadBase('12', '100', 2)).toEqual({ ok: true, value: '1200' });
    expect(cantidadBase('2.5', '500', 0)).toEqual({ ok: true, value: '1250' });
    expect(cantidadBase('0.5', '1', 0).ok).toBe(false);
    expect(cantidadBase('0.333', '1', 2).ok).toBe(false);
  });

  it('calcula el avance de recepción sin que un sobrante compense un faltante', () => {
    expect(avanceRecepcion([{ cantidadBase: '100', recibidaBase: '150' }, { cantidadBase: '100', recibidaBase: '0' }])).toBe('50');
    expect(avanceRecepcion([{ cantidadBase: '3', recibidaBase: '1' }])).toBe('33.3');
    expect(avanceRecepcion([])).toBe('0');
  });

  it('hace cumplir el ciclo de vida y la segregación de funciones', () => {
    expect(validarEdicion('BORRADOR').ok).toBe(true);
    expect(validarEdicion('APROBADA').ok).toBe(false);
    const sod = validarAprobacion('BORRADOR', 'u1', 'u1');
    expect(!sod.ok && sod.error.codigo).toBe('SOD');
    expect(validarAprobacion('BORRADOR', 'u1', 'u2').ok).toBe(true);
    expect(validarAprobacion('APROBADA', 'u1', 'u2').ok).toBe(false);
    expect(validarAnulacion('APROBADA', 0).ok).toBe(true);
    const conRecepcion = validarAnulacion('APROBADA', 1);
    expect(!conRecepcion.ok && conRecepcion.error.mensaje).toContain('cierre el saldo');
    expect(validarAnulacion('RECIBIDA', 0).ok).toBe(false);
    expect(validarCierre('RECIBIDA_PARCIAL').ok).toBe(true);
    expect(validarCierre('BORRADOR').ok).toBe(false);
  });
});