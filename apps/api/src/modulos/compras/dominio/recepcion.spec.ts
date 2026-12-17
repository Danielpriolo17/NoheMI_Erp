import {
  compararConteo, condicionesPago, costoBaseOc, estadoOcTrasRecepcion, revisarMargen, validarConteo, valorarRecepcion,
} from './recepcion';

describe('Recepción ciega (RF-08, CB-07)', () => {
  const esperadas = [
    { lineaOcId: 'L1', productoId: 'CAB', pendienteBase: '1200' },
    { lineaOcId: 'L2', productoId: 'TOR', pendienteBase: '1000' },
    { lineaOcId: 'L3', productoId: 'TAL', pendienteBase: '2' },
  ];

  it('sin diferencias no genera acta', () => {
    const r = compararConteo(esperadas, [
      { productoId: 'CAB', contadaBase: '1200', averiadaBase: '0' },
      { productoId: 'TOR', contadaBase: '1000', averiadaBase: '0' },
      { productoId: 'TAL', contadaBase: '2', averiadaBase: '0' },
    ]);
    expect(r.discrepancias).toEqual([]);
    expect(r.lineas.map((l) => l.aceptadaBase)).toEqual(['1200', '1000', '2']);
  });

  it('detecta faltantes, sobrantes, averías e ítems no pedidos', () => {
    const r = compararConteo(esperadas, [
      { productoId: 'CAB', contadaBase: '1100', averiadaBase: '0' },
      { productoId: 'TOR', contadaBase: '1050', averiadaBase: '30' },
      { productoId: 'BRO', contadaBase: '5', averiadaBase: '1' },
    ]);
    expect(r.discrepancias).toEqual([
      { tipo: 'FALTANTE', productoId: 'CAB', lineaOcId: 'L1', cantidadBase: '100' },
      { tipo: 'SOBRANTE', productoId: 'TOR', lineaOcId: 'L2', cantidadBase: '50' },
      { tipo: 'AVERIA', productoId: 'TOR', lineaOcId: 'L2', cantidadBase: '30' },
      { tipo: 'FALTANTE', productoId: 'TAL', lineaOcId: 'L3', cantidadBase: '2' },
      { tipo: 'SOBRANTE', productoId: 'BRO', lineaOcId: null, cantidadBase: '5' },
      { tipo: 'AVERIA', productoId: 'BRO', lineaOcId: null, cantidadBase: '1' },
    ]);
    expect(r.lineas).toEqual([
      { productoId: 'CAB', lineaOcId: 'L1', aceptadaBase: '1100' },
      { productoId: 'TOR', lineaOcId: 'L2', aceptadaBase: '1020' },
      { productoId: 'BRO', lineaOcId: null, aceptadaBase: '4' },
    ]);
  });

  it('valida decimales, averías y una serie por unidad buena', () => {
    const productos = new Map([
      ['TOR', { sku: 'TOR', decimales: 0, controlaSerie: false, esKit: false, activo: true }],
      ['TAL', { sku: 'TAL', decimales: 0, controlaSerie: true, esKit: false, activo: true }],
    ]);
    const linea = (productoId: string, contadaBase: string, averiadaBase = '0', series: string[] = []) => ({ productoId, contadaBase, averiadaBase, series });
    expect(validarConteo([linea('TOR', '0')], productos).ok).toBe(false);
    expect(validarConteo([linea('TOR', '1.5')], productos).ok).toBe(false);
    expect(validarConteo([linea('TOR', '2', '3')], productos).ok).toBe(false);
    const sinSerie = validarConteo([linea('TAL', '2', '1')], productos);
    expect(!sinSerie.ok && sinSerie.error.mensaje).toContain('registre 1 número(s) de serie');
    expect(validarConteo([linea('TAL', '2', '1', ['S1'])], productos).ok).toBe(true);
    expect(validarConteo([linea('TAL', '2', '0', ['S1', 'S1'])], productos).ok).toBe(false);
    expect(validarConteo([linea('TOR', '2', '0', ['X'])], productos).ok).toBe(false);
  });

  it('valoriza lo aceptado con flete y seguro prorrateados por valor', () => {
    expect(costoBaseOc('250000', '5', '100').toString()).toBe('2375');
    const v = valorarRecepcion(
      [
        { clave: 'CAB', aceptadaBase: '1100', costoBase: '2375', tarifaPct: '19' },
        { clave: 'TOR', aceptadaBase: '1020', costoBase: '120', tarifaPct: '19' },
        { clave: 'NADA', aceptadaBase: '0', costoBase: '50', tarifaPct: '19' },
      ],
      '80000',
      '7700',
    );
    if (!v.ok) throw new Error(v.error.mensaje);
    // Mercancía 2.612.500 + 122.400 = 2.734.900; gastos 87.700 → 3,2067 % del valor
    expect(v.value.mercancia.toString()).toBe('2734900');
    expect(v.value.costoEntrada.get('CAB')?.toString()).toBe('2451.159091');
    expect(v.value.costoEntrada.get('TOR')?.toString()).toBe('123.848039');
    expect(v.value.costoEntrada.has('NADA')).toBe(false);
    expect([v.value.subtotal.toString(), v.value.impuestos.toString(), v.value.total.toString()]).toEqual(['2822600', '519631', '3342231']);
    expect(valorarRecepcion([{ clave: 'X', aceptadaBase: '0', costoBase: '1', tarifaPct: null }], '1000', '0').ok).toBe(false);
  });

  it('decide el estado de la OC y las condiciones de pago', () => {
    expect(estadoOcTrasRecepcion([{ cantidadBase: '10', recibidaBase: '12' }], false)).toBe('RECIBIDA');
    expect(estadoOcTrasRecepcion([{ cantidadBase: '10', recibidaBase: '4' }], false)).toBe('RECIBIDA_PARCIAL');
    expect(estadoOcTrasRecepcion([{ cantidadBase: '10', recibidaBase: '4' }], true)).toBe('CERRADA');
    expect(condicionesPago('2026-12-16', { plazoDias: 30, prontoPagoPct: '2', prontoPagoDias: 10 })).toEqual({ vencimiento: '2027-01-15', prontoPagoPct: '2', prontoPagoHasta: '2026-12-26' });
    expect(condicionesPago('2026-12-16', { plazoDias: 0, prontoPagoPct: '0', prontoPagoDias: 0 }).prontoPagoHasta).toBeNull();
  });

  it('alerta si el nuevo costo erosiona el margen mínimo', () => {
    expect(revisarMargen('2451.159642', '20', '2900')).toEqual({ precioMinimo: '2941.39157', erosiona: true });
    expect(revisarMargen('2451.159642', '20', '3000').erosiona).toBe(false);
    expect(revisarMargen('100', '0', null)).toEqual({ precioMinimo: '100', erosiona: false });
  });
});