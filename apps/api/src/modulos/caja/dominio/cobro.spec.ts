import type { PagoValidado } from '@nohemi/contracts';
import { descuentoTotal, documentoSugerido, documentoVenta, estadoConfirmacion, ivaPorTarifa, numeroAlistamiento, planEntregas, resumirPagos, sumarDiasFecha, tipoNumeracion, totalesVenta } from './cobro';

const efectivo = (valor: string, recibido: string): PagoValidado => ({ medio: 'EFECTIVO', valor, recibido });

describe('Cobro en caja (RF-14, RF-18)', () => {
  it('los pagos mixtos cuadran exactamente; el efectivo da vueltos', () => {
    const pagos: PagoValidado[] = [
      efectivo('50000', '100000'),
      { medio: 'TARJETA_DEBITO', valor: '30000', numeroAprobacion: '123456' },
      { medio: 'TRANSFERENCIA', valor: '13915', banco: 'BANCOLOMBIA', referencia: 'M123456' },
      { medio: 'CREDITO_INTERNO', valor: '6085' },
    ];
    expect(resumirPagos('100000', pagos)).toEqual({ ok: true, value: { cambio: '50000.00', credito: '6085.00', pendientesConfirmacion: 1 } });
    const falta = resumirPagos('100000.01', pagos);
    expect(!falta.ok && falta.error).toMatchObject({ codigo: 'VALIDACION', mensaje: 'Faltan $0.01 por pagar', detalle: { pagado: '100000.00' } });
    const sobra = resumirPagos('90000', pagos);
    expect(!sobra.ok && sobra.error.mensaje).toBe('Los pagos superan el total en $10000.00');
    expect(resumirPagos('50000', [efectivo('50000', '40000')]).ok).toBe(false);
  });

  it('transferencias y cheques quedan pendientes de tesorería', () => {
    expect(estadoConfirmacion('TRANSFERENCIA')).toBe('PENDIENTE');
    expect(estadoConfirmacion('CHEQUE')).toBe('PENDIENTE');
    expect(estadoConfirmacion('EFECTIVO')).toBe('NO_REQUIERE');
  });

  it('el crédito exige factura electrónica; el consumidor final recibe POS', () => {
    expect(documentoVenta('POS', '0').ok).toBe(true);
    expect(documentoVenta('POS', '1').ok).toBe(false);
    expect(documentoVenta('ELECTRONICA', '1')).toEqual({ ok: true, value: 'ELECTRONICA' });
    expect(documentoSugerido(true)).toBe('POS');
    expect(documentoSugerido(false)).toBe('ELECTRONICA');
    expect(tipoNumeracion('POS')).toBe('TIRILLA_POS');
    expect(tipoNumeracion('ELECTRONICA')).toBe('FACTURA_ELECTRONICA');
  });

  it('planea la entrega: todo, o en parcial solo lo que se lleva', () => {
    const lineas = [
      { productoUnidadId: 'a', sku: 'CEM', cantidad: '10', factor: '1' },
      { productoUnidadId: 'b', sku: 'TUB', cantidad: '2', factor: '6' },
    ];
    expect(Object.fromEntries((planEntregas(lineas, 'INMEDIATA', []) as { value: Map<string, string> }).value)).toEqual({ a: '10', b: '12' });
    expect(Object.fromEntries((planEntregas(lineas, 'PARCIAL', [{ productoUnidadId: 'b', cantidad: '1' }]) as { value: Map<string, string> }).value)).toEqual({ a: '0', b: '6' });
    const demas = planEntregas(lineas, 'PARCIAL', [{ productoUnidadId: 'a', cantidad: '11' }]);
    expect(!demas.ok && demas.error.mensaje).toBe('CEM: se lleva más de lo que compra');
    expect(planEntregas(lineas, 'PARCIAL', [{ productoUnidadId: 'x', cantidad: '1' }]).ok).toBe(false);
  });

  it('totales, descuento informativo, IVA por tarifa, fechas y numeración', () => {
    const lineas = [
      { precioLista: '10000', cantidad: '3', subtotal: '28500', iva: '5415', ivaPct: '19' },
      { precioLista: '5000', cantidad: '2', subtotal: '10000', iva: '0', ivaPct: '0' },
    ];
    expect(totalesVenta(lineas)).toEqual({ subtotal: '38500.00', impuestos: '5415.00', total: '43915.00' });
    expect(descuentoTotal(lineas)).toBe('1500.00');
    expect(ivaPorTarifa(lineas)).toEqual([
      { tarifa: '19', base: '28500.00', iva: '5415.00' },
      { tarifa: '0', base: '10000.00', iva: '0.00' },
    ]);
    expect(sumarDiasFecha('2026-12-29', 30)).toBe('2027-01-28');
    expect(numeroAlistamiento(42n)).toBe('AL-000042');
  });
});