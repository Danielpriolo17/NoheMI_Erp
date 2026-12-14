import { type ContextoMerma, periodoDe, validarMerma } from './merma';

const ctx = (extra: Partial<ContextoMerma> = {}): ContextoMerma => ({
  sku: 'CAB-312',
  esKit: false,
  controlaSerie: false,
  estado: 'ACTIVO',
  decimales: 2,
  unidadBase: 'M',
  categoria: 'Cables',
  topePct: '2',
  empaque: null,
  acumulado: { salidasMes: '1000', mermaMes: '5', umbralSuperado: false },
  ...extra,
});
const r = (x: ReturnType<typeof validarMerma>) => (x.ok ? x.value : x.error);

describe('Merma de corte y apertura de empaques (CB-05)', () => {
  it('admite la merma de corte hasta el tope del mes', () => {
    expect(r(validarMerma({ origen: 'CORTE', cantidad: '15', empaquesAbiertos: null }, ctx(), 'Retazo final del rollo'))).toEqual({
      cantidad: '15',
      porcentajeResultante: '2.0000',
      justificacion: 'Merma técnica de corte: 15 M. Retazo final del rollo',
    });
    expect(r(validarMerma({ origen: 'CORTE', cantidad: '15.01', empaquesAbiertos: null }, ctx(), null))).toMatchObject({ codigo: 'MERMA_EXCEDIDA' });
    expect(r(validarMerma({ origen: 'CORTE', cantidad: '1', empaquesAbiertos: null }, ctx({ acumulado: { salidasMes: '0', mermaMes: '0', umbralSuperado: false } }), null))).toMatchObject({ codigo: 'MERMA_EXCEDIDA' });
    expect(r(validarMerma({ origen: 'CORTE', cantidad: '1', empaquesAbiertos: null }, ctx({ acumulado: { salidasMes: '9000', mermaMes: '0', umbralSuperado: true } }), null))).toMatchObject({ codigo: 'MERMA_EXCEDIDA' });
  });

  it('rechaza lo que no se fracciona o no tiene tope', () => {
    const msj = (x: ReturnType<typeof validarMerma>) => (x.ok ? 'OK' : x.error.mensaje);
    expect(msj(validarMerma({ origen: 'CORTE', cantidad: '0', empaquesAbiertos: null }, ctx(), null))).toContain('Indique la merma');
    expect(msj(validarMerma({ origen: 'CORTE', cantidad: '1.234', empaquesAbiertos: null }, ctx(), null))).toContain('hasta 2 decimales');
    expect(msj(validarMerma({ origen: 'CORTE', cantidad: '1', empaquesAbiertos: null }, ctx({ topePct: '0' }), null))).toContain('no admite merma');
    expect(msj(validarMerma({ origen: 'CORTE', cantidad: '1', empaquesAbiertos: null }, ctx({ controlaSerie: true }), null))).toContain('controla serie');
    expect(msj(validarMerma({ origen: 'CORTE', cantidad: '1', empaquesAbiertos: null }, ctx({ esKit: true }), null))).toContain('es un kit');
  });

  it('registra la apertura de empaques con o sin merma', () => {
    const caja = { codigo: 'CAJA', factor: '500' };
    const tornillos = ctx({ unidadBase: 'UND', decimales: 0, empaque: caja, acumulado: { salidasMes: '2000', mermaMes: '0', umbralSuperado: false } });
    expect(r(validarMerma({ origen: 'APERTURA_EMPAQUE', cantidad: '0', empaquesAbiertos: 2 }, tornillos, null))).toEqual({
      cantidad: null,
      porcentajeResultante: null,
      justificacion: 'Apertura de 2 CAJA × 500 UND sin merma',
    });
    expect(r(validarMerma({ origen: 'APERTURA_EMPAQUE', cantidad: '7', empaquesAbiertos: 1 }, tornillos, 'Tornillos sin rosca'))).toMatchObject({
      cantidad: '7',
      justificacion: 'Apertura de 1 CAJA × 500 UND: 7 UND de merma. Tornillos sin rosca',
    });
    const msj = (x: ReturnType<typeof validarMerma>) => (x.ok ? 'OK' : x.error.mensaje);
    expect(msj(validarMerma({ origen: 'APERTURA_EMPAQUE', cantidad: '501', empaquesAbiertos: 1 }, tornillos, null))).toContain('supera el contenido');
    expect(msj(validarMerma({ origen: 'APERTURA_EMPAQUE', cantidad: '1', empaquesAbiertos: 0 }, tornillos, null))).toContain('cuántos empaques');
    expect(msj(validarMerma({ origen: 'APERTURA_EMPAQUE', cantidad: '1', empaquesAbiertos: 1 }, ctx(), null))).toContain('empaque cerrado');
    expect(periodoDe('2026-12-11')).toBe(202612);
  });
});