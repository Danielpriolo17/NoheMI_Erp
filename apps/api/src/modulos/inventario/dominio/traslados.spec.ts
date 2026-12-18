import { compararRecepcionTraslado, horasConfirmacion, limiteConfirmacion, validarDespacho, validarReceptor } from './traslados';

describe('Traslados entre bodegas (RF-10)', () => {
  const productos = new Map([
    ['CAB', { sku: 'CAB', decimales: 2, controlaSerie: false, esKit: false, activo: true }],
    ['TAL', { sku: 'TAL', decimales: 0, controlaSerie: true, esKit: false, activo: true }],
    ['KIT', { sku: 'KIT', decimales: 0, controlaSerie: false, esKit: true, activo: true }],
  ]);
  const disponibles = new Map([
    ['CAB', '100'],
    ['TAL', '3'],
  ]);
  const series = new Set(['TAL|S1', 'TAL|S2', 'TAL|S3']);

  it('valida existencia, decimales y series en el origen', () => {
    const ok = validarDespacho(
      [
        { productoId: 'CAB', cantidadBase: '50.5', series: [] },
        { productoId: 'TAL', cantidadBase: '2', series: ['S1', 'S2'] },
      ],
      productos,
      disponibles,
      series,
    );
    expect(ok.ok).toBe(true);
    const sinStock = validarDespacho([{ productoId: 'CAB', cantidadBase: '100.01', series: [] }], productos, disponibles, series);
    expect(!sinStock.ok && sinStock.error.codigo).toBe('STOCK_INSUFICIENTE');
    expect(validarDespacho([{ productoId: 'CAB', cantidadBase: '1.001', series: [] }], productos, disponibles, series).ok).toBe(false);
    expect(validarDespacho([{ productoId: 'KIT', cantidadBase: '1', series: [] }], productos, disponibles, series).ok).toBe(false);
    const ajena = validarDespacho([{ productoId: 'TAL', cantidadBase: '1', series: ['X9'] }], productos, disponibles, series);
    expect(!ajena.ok && ajena.error.mensaje).toContain('no está en stock en la bodega origen');
    expect(validarDespacho([{ productoId: 'TAL', cantidadBase: '2', series: ['S1'] }], productos, disponibles, series).ok).toBe(false);
  });

  const enviadas = [
    { productoId: 'CAB', sku: 'CAB', decimales: 2, controlaSerie: false, enviadaBase: '50', costoUnitario: '2427.75', series: [] },
    { productoId: 'TAL', sku: 'TAL', decimales: 0, controlaSerie: true, enviadaBase: '2', costoUnitario: '350000', series: ['S1', 'S2'] },
  ];

  it('sin faltantes no abre investigación', () => {
    const r = compararRecepcionTraslado(enviadas, [
      { productoId: 'CAB', recibidaBase: '50', series: [] },
      { productoId: 'TAL', recibidaBase: '2', series: ['S2', 'S1'] },
    ]);
    if (!r.ok) throw new Error(r.error.mensaje);
    expect(r.value.faltantes).toEqual([]);
  });

  it('retiene los faltantes valorizados al costo del despacho', () => {
    const r = compararRecepcionTraslado(enviadas, [
      { productoId: 'CAB', recibidaBase: '47.5', series: [] },
      { productoId: 'TAL', recibidaBase: '1', series: ['S2'] },
    ]);
    if (!r.ok) throw new Error(r.error.mensaje);
    expect(r.value.faltantes).toEqual([
      { productoId: 'CAB', cantidadBase: '2.5', valor: '6069.38' },
      { productoId: 'TAL', cantidadBase: '1', valor: '350000' },
    ]);
    expect(r.value.lineas[1]).toMatchObject({ seriesRecibidas: ['S2'], seriesFaltantes: ['S1'] });
    // Un producto sin contar es faltante completo
    const nada = compararRecepcionTraslado(enviadas, [{ productoId: 'TAL', recibidaBase: '2', series: ['S1', 'S2'] }]);
    expect(nada.ok && nada.value.faltantes).toEqual([{ productoId: 'CAB', cantidadBase: '50', valor: '121387.5' }]);
  });

  it('rechaza conteos imposibles', () => {
    expect(compararRecepcionTraslado(enviadas, [{ productoId: 'CAB', recibidaBase: '51', series: [] }]).ok).toBe(false);
    expect(compararRecepcionTraslado(enviadas, [{ productoId: 'OTRO', recibidaBase: '1', series: [] }]).ok).toBe(false);
    expect(compararRecepcionTraslado(enviadas, [{ productoId: 'TAL', recibidaBase: '1', series: ['S9'] }]).ok).toBe(false);
    expect(compararRecepcionTraslado(enviadas, [{ productoId: 'TAL', recibidaBase: '2', series: ['S1'] }]).ok).toBe(false);
  });

  it('calcula el límite de confirmación y separa funciones', () => {
    expect(limiteConfirmacion(new Date('2026-12-17T15:00:00Z'), 48).toISOString()).toBe('2026-12-19T15:00:00.000Z');
    expect([horasConfirmacion(24), horasConfirmacion('72'), horasConfirmacion(0), horasConfirmacion('x'), horasConfirmacion(null)]).toEqual([24, 72, 48, 48, 48]);
    const t = { despachadoPorId: 'D', responsableTransporteId: 'T' };
    expect(validarReceptor('D', t).ok).toBe(false);
    expect(validarReceptor('T', t).ok).toBe(false);
    expect(validarReceptor('R', t).ok).toBe(true);
  });
});