import { evaluarApertura, parametroDinero, validarBase } from './turnos';

const terminal = { id: 't1', codigo: 'CAJA-01', nombre: 'Caja 1', tipo: 'POS', activa: true, sucursalId: 's1', sucursal: 'Principal' };
const turno = { id: 'x', cajeroId: 'u2', terminalCodigo: 'CAJA-09', abiertoEn: new Date() };
const base = { terminal, operaSucursal: true, turnoTerminal: null, turnoCajero: null, puedeCrear: true };

describe('Apertura de turno (RF-18)', () => {
  it('abre solo en una terminal POS activa de su sede, sin turnos pendientes', () => {
    expect(evaluarApertura(base)).toEqual({ puede: true, motivo: null });
    expect(evaluarApertura({ ...base, puedeCrear: false }).motivo).toMatch(/rol/);
    expect(evaluarApertura({ ...base, terminal: null }).motivo).toMatch(/terminal POS/);
    expect(evaluarApertura({ ...base, terminal: { ...terminal, tipo: 'VENDEDOR' } }).motivo).toMatch(/no es una terminal POS/);
    expect(evaluarApertura({ ...base, terminal: { ...terminal, activa: false } }).motivo).toMatch(/inactiva/);
    expect(evaluarApertura({ ...base, operaSucursal: false }).motivo).toMatch(/sede/);
    expect(evaluarApertura({ ...base, turnoTerminal: turno }).motivo).toMatch(/ya tiene un turno/);
    expect(evaluarApertura({ ...base, turnoCajero: turno }).motivo).toMatch(/CAJA-09/);
  });

  it('la base va de 0 al tope, redondeada al centavo', () => {
    expect(validarBase('200000', '2000000')).toEqual({ ok: true, value: '200000.00' });
    expect(validarBase('0', '2000000')).toEqual({ ok: true, value: '0.00' });
    const r = validarBase('2000000.01', '2000000');
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error.detalle).toEqual({ campo: 'baseInicial' });
  });

  it('lee parámetros en pesos con valor por defecto', () => {
    expect(parametroDinero(300000, '1')).toBe('300000.00');
    expect(parametroDinero('150000', '1')).toBe('150000.00');
    expect(parametroDinero('abc', '200000')).toBe('200000.00');
    expect(parametroDinero(-5, '200000')).toBe('200000.00');
  });
});