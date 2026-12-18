import { validarNuevaClave } from './politica-clave';

describe('Política de clave', () => {
  it('rechaza claves que contienen el usuario (sin importar mayúsculas)', () => {
    expect(validarNuevaClave('Mi#Clave-CAJA01-2026', 'caja01').ok).toBe(false);
    expect(validarNuevaClave('Ferreteria#2026Segura', 'caja01')).toEqual({ ok: true, value: 'Ferreteria#2026Segura' });
    expect(validarNuevaClave('ab#Clave2026XYZ', 'ab').ok).toBe(true); // usuarios de < 3 caracteres no aplican
  });
});