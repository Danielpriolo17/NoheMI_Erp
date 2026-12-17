import { digitoVerificacion, formatoNit, normalizarIdentificacion } from './identificacion';

describe('Identificación tributaria (NIT y DV de la DIAN)', () => {
  it('calcula el dígito de verificación módulo 11', () => {
    expect(digitoVerificacion('800197268')).toBe('4'); // DIAN
    expect(digitoVerificacion('860034313')).toBe('7'); // Davivienda
    expect(digitoVerificacion('890903938')).toBe('8'); // Bancolombia
    expect(digitoVerificacion('8.001.972-68')).toBe('4');
    expect(() => digitoVerificacion('')).toThrow(RangeError);
  });

  it('normaliza el NIT y exige que el DV escrito coincida', () => {
    expect(normalizarIdentificacion('NIT', ' 800.197.268 ')).toEqual({ ok: true, value: { numero: '800197268', dv: '4' } });
    expect(normalizarIdentificacion('NIT', '800197268-4')).toEqual({ ok: true, value: { numero: '800197268', dv: '4' } });
    expect(normalizarIdentificacion('NIT', '800197268', '4').ok).toBe(true);
    const r = normalizarIdentificacion('NIT', '800197268-5');
    expect(!r.ok && r.error.mensaje).toBe('El dígito de verificación no corresponde: para 800197268 es 4');
    expect(normalizarIdentificacion('NIT', '12AB').ok).toBe(false);
  });

  it('valida cédulas y documentos extranjeros', () => {
    expect(normalizarIdentificacion('CC', '1.020.304.050')).toEqual({ ok: true, value: { numero: '1020304050', dv: null } });
    expect(normalizarIdentificacion('CC', 'A123').ok).toBe(false);
    expect(normalizarIdentificacion('PASAPORTE', 'ab-123456')).toEqual({ ok: true, value: { numero: 'AB-123456', dv: null } });
    expect(formatoNit('800197268', '4')).toBe('800.197.268-4');
    expect(formatoNit('AB-1', null)).toBe('AB-1');
  });
});