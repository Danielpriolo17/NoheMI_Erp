import { randomBytes } from 'node:crypto';
import { CodigoSalida } from '@nohemi/contracts';
import { cerrarAlistamiento, codigoSalida, diasEntre, hashCodigo, medidasEntrega, motivoPorteria, numeroDocumento, parametroDias, validarVale } from './entregas';

const lineas = [
  { id: 'l1', sku: 'CEM', productoId: 'p1', cantidadBase: '10' },
  { id: 'l2', sku: 'VAR', productoId: 'p2', cantidadBase: '6' },
];

describe('Entregas (RF-15, CB-02, CB-07)', () => {
  it('cierra el alistamiento completo o con faltante (stock fantasma)', () => {
    expect(cerrarAlistamiento(lineas, [{ lineaId: 'l1', alistada: '10' }, { lineaId: 'l2', alistada: '6' }])).toMatchObject({ ok: true, value: { estado: 'ALISTADA', faltantes: [], hayQueEntregar: true } });
    const corta = cerrarAlistamiento(lineas, [{ lineaId: 'l1', alistada: '7.5' }, { lineaId: 'l2', alistada: '0' }]);
    expect(corta).toMatchObject({
      ok: true,
      value: { estado: 'CON_FALTANTE', faltantes: [{ sku: 'CEM', faltante: '2.5' }, { sku: 'VAR', productoId: 'p2', faltante: '6' }], lineas: [{ id: 'l1', alistada: '7.5', faltante: '2.5' }, { id: 'l2', alistada: '0', faltante: '6' }] },
    });
    expect(cerrarAlistamiento(lineas, [{ lineaId: 'l1', alistada: '0' }, { lineaId: 'l2', alistada: '0' }])).toMatchObject({ ok: true, value: { hayQueEntregar: false } });
    expect(cerrarAlistamiento(lineas, [{ lineaId: 'l1', alistada: '11' }, { lineaId: 'l2', alistada: '6' }]).ok).toBe(false);
    expect(cerrarAlistamiento(lineas, [{ lineaId: 'l1', alistada: '10' }]).ok).toBe(false);
    expect(cerrarAlistamiento(lineas, [{ lineaId: 'l1', alistada: '1' }, { lineaId: 'l1', alistada: '1' }]).ok).toBe(false);
  });

  it('el código de salida es legible, reproducible e imposible de fabricar sin la clave', () => {
    const clave = randomBytes(32);
    const c = codigoSalida(clave, '0198-uuid', 'OS-000123');
    expect(c).toMatch(/^OS000123-[A-Z2-7]{16}$/);
    expect(CodigoSalida.parse(c.toLowerCase())).toBe(c);
    expect(codigoSalida(clave, '0198-uuid', 'OS-000123')).toBe(c);
    expect(codigoSalida(randomBytes(32), '0198-uuid', 'OS-000123')).not.toBe(c);
    expect(hashCodigo(` ${c.toLowerCase()} `)).toBe(hashCodigo(c));
    expect(numeroDocumento('VR', 7)).toBe('VR-000007');
  });

  it('portería libera una sola vez, solo retiros listos', () => {
    expect(motivoPorteria({ tipo: 'RETIRO_INMEDIATO', estado: 'CARGADO', porteria: null })).toBeNull();
    expect(motivoPorteria({ tipo: 'RETIRO_PARCIAL', estado: 'CARGADO', porteria: { en: 'x', por: 'Vigilante' } })).toMatch(/dos veces/);
    expect(motivoPorteria({ tipo: 'DOMICILIO', estado: 'CARGADO', porteria: null })).toMatch(/sin ruta/);
    expect(motivoPorteria({ tipo: 'DOMICILIO', estado: 'CARGADO', porteria: null, ruta: { numero: 'RT-000001', estado: 'PLANEADA' } })).toMatch(/RT-000001 no tiene el cargue/);
    expect(motivoPorteria({ tipo: 'DOMICILIO', estado: 'CARGADO', porteria: null, ruta: { numero: 'RT-000001', estado: 'EN_CARGUE' } })).toBeNull();
    expect(motivoPorteria({ tipo: 'DOMICILIO', estado: 'ANULADO', porteria: null, ruta: null })).toMatch(/anulada/);
    expect(motivoPorteria({ tipo: 'RETIRO_INMEDIATO', estado: 'EN_ALISTAMIENTO', porteria: null })).toMatch(/lista/);
  });

  it('el vale no excede lo pendiente y retira de una sola bodega', () => {
    const pendientes = new Map([
      ['f1', { sku: 'CEM', bodegaId: 'b1', pendiente: '250' }],
      ['f2', { sku: 'ARE', bodegaId: 'b2', pendiente: '3' }],
    ]);
    expect(validarVale([{ facturaLineaId: 'f1', cantidad: '50' }], pendientes)).toEqual({ ok: true, value: { bodegaId: 'b1' } });
    const excede = validarVale([{ facturaLineaId: 'f1', cantidad: '251' }], pendientes);
    expect(!excede.ok && excede.error).toMatchObject({ codigo: 'CUSTODIA_EXCEDIDA', mensaje: 'CEM: quedan 250 por retirar y se piden 251' });
    expect(validarVale([{ facturaLineaId: 'f1', cantidad: '1' }, { facturaLineaId: 'f2', cantidad: '1' }], pendientes).ok).toBe(false);
    expect(validarVale([{ facturaLineaId: 'otra', cantidad: '1' }], pendientes).ok).toBe(false);
  });

  it('antigüedad en días y parámetros', () => {
    expect(diasEntre('2026-10-31', '2026-12-30')).toBe(60);
    expect(parametroDias('45', 60)).toBe(45);
    expect(parametroDias('x', 60)).toBe(60);
    expect(parametroDias(0, 60)).toBe(60);
  });

  it('RF-16: peso y volumen de la entrega, hacia arriba y avisando lo que no tiene medidas', () => {
    expect(medidasEntrega([
      { cantidad: '10', pesoKgBase: '50', volumenM3Base: '0.036' },
      { cantidad: '3', pesoKgBase: '0.3333', volumenM3Base: '0.00011' },
    ])).toEqual({ pesoKg: '501.00', volumenM3: '0.361', sinMedidas: false });
    expect(medidasEntrega([{ cantidad: '2', pesoKgBase: '1.001', volumenM3Base: '0' }])).toEqual({ pesoKg: '2.01', volumenM3: '0.000', sinMedidas: true });
    expect(medidasEntrega([])).toEqual({ pesoKg: '0.00', volumenM3: '0.000', sinMedidas: false });
    expect(numeroDocumento('RT', 42)).toBe('RT-000042');
  });

});