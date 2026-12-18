import { clasificarStock, consumoDiario, puntoReorden, sugerirCompra, tieneParametros } from './reposicion';

const p = (stockMinimo: string, stockMaximo: string, diasReposicion = 0) => ({ stockMinimo, stockMaximo, diasReposicion });
const s = (disponible: string, extra: { fisico?: string; porRecibir?: string; consumoDiario?: string } = {}) => ({
  fisico: extra.fisico ?? disponible,
  disponible,
  porRecibir: extra.porRecibir ?? '0',
  consumoDiario: extra.consumoDiario ?? '0',
});

describe('Reposición (RF-08 / RF-09)', () => {
  it('calcula consumo diario y punto de reorden', () => {
    expect(consumoDiario('900', 90)).toBe('10');
    expect(consumoDiario('100', 90)).toBe('1.1111');
    expect(puntoReorden(p('200', '0', 7), '10').toString()).toBe('270');
    expect(tieneParametros(p('0', '0', 0))).toBe(false);
  });

  it('clasifica el nivel con el disponible (lo vendible hoy)', () => {
    expect(clasificarStock(p('0', '0'), s('0'))).toBe('SIN_PARAMETROS');
    expect(clasificarStock(p('100', '500'), s('0'))).toBe('AGOTADO');
    expect(clasificarStock(p('100', '500'), s('100'))).toBe('BAJO_MINIMO');
    expect(clasificarStock(p('100', '500', 7), s('150', { consumoDiario: '10' }))).toBe('REORDEN');
    // Lo ya pedido cubre el reorden
    expect(clasificarStock(p('100', '500', 7), s('150', { consumoDiario: '10', porRecibir: '100' }))).toBe('NORMAL');
    expect(clasificarStock(p('100', '500'), s('300', { fisico: '520' }))).toBe('SOBRE_MAXIMO');
    expect(clasificarStock(p('100', '500'), s('300'))).toBe('NORMAL');
    // El disponible bajo con físico alto (reservas, custodia) también alerta
    expect(clasificarStock(p('100', '0'), s('40', { fisico: '400' }))).toBe('BAJO_MINIMO');
  });

  it('sugiere volver al máximo, redondeando al empaque de compra', () => {
    // Cable: mínimo 300 m, máximo 1.000 m, compra por ROLLO × 100; quedan 250 m
    expect(sugerirCompra(p('300', '1000'), s('250'), '100', 2)).toMatchObject({ base: '800', empaques: '8', objetivo: '1000' });
    // 260 m → faltan 740 → 8 rollos (no 7,4)
    expect(sugerirCompra(p('300', '1000'), s('260'), '100', 2)).toMatchObject({ base: '800', empaques: '8' });
    // Lo pedido sin recibir se descuenta
    expect(sugerirCompra(p('300', '1000'), s('250', { porRecibir: '500' }), '100', 2)).toMatchObject({ base: '300', empaques: '3' });
    expect(sugerirCompra(p('300', '1000'), s('500'), '100', 2)).toBeNull();
  });

  it('sin máximo cubre el reorden más un ciclo (al menos 2 × mínimo) y redondea a la unidad', () => {
    // Taladros: mínimo 2, 7 días de reposición, 0,5 por día → reorden 5,5; objetivo 9; quedan 3
    expect(sugerirCompra(p('2', '0', 7), s('3', { consumoDiario: '0.5' }), null, 0)).toMatchObject({ puntoReorden: '5.5', objetivo: '9', base: '6', empaques: null, coberturaDias: '6' });
    // Sin consumo histórico: 2 × mínimo
    expect(sugerirCompra(p('10', '0'), s('4'), null, 0)).toMatchObject({ objetivo: '20', base: '16', coberturaDias: null });
    expect(sugerirCompra(p('10', '0'), s('3.25'), null, 2)).toMatchObject({ base: '16.75' });
  });
});