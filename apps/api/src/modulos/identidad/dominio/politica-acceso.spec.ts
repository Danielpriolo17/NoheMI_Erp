import { MAX_INTENTOS_FALLIDOS, dentroDeHorario, horaLocal, registrarIntentoFallido, verificarCuentaHabilitada } from './politica-acceso';
import { combinarPermisos, tieneCapacidad, tienePermiso } from './sesion';

const AHORA = new Date('2026-12-03T15:00:00Z'); // jueves 10:00 en Bogotá
const activa = { estado: 'ACTIVO' as const, intentosFallidos: 0, bloqueadoHasta: null };
const codigo = (r: { ok: boolean; error?: { codigo: string } }) => (r.ok ? 'OK' : r.error?.codigo);

describe('Política de acceso (RF-01, RNF-03)', () => {
  it('habilita cuentas activas y rechaza inactivas, bloqueadas y en bloqueo temporal', () => {
    expect(codigo(verificarCuentaHabilitada(activa, AHORA))).toBe('OK');
    expect(codigo(verificarCuentaHabilitada({ ...activa, estado: 'INACTIVO' }, AHORA))).toBe('CREDENCIALES_INVALIDAS');
    expect(codigo(verificarCuentaHabilitada({ ...activa, estado: 'BLOQUEADO' }, AHORA))).toBe('CUENTA_BLOQUEADA');
    const r = verificarCuentaHabilitada({ ...activa, bloqueadoHasta: new Date(AHORA.getTime() + 61_000) }, AHORA);
    expect(r.ok ? null : r.error.detalle).toEqual({ minutosRestantes: 2 });
    expect(codigo(verificarCuentaHabilitada({ ...activa, bloqueadoHasta: new Date(AHORA.getTime() - 1) }, AHORA))).toBe('OK');
  });

  it('bloquea 15 minutos al quinto intento y reinicia tras un bloqueo vencido', () => {
    let c: { estado: 'ACTIVO'; intentosFallidos: number; bloqueadoHasta: Date | null } = { ...activa };
    for (let i = 1; i < MAX_INTENTOS_FALLIDOS; i++) {
      const r = registrarIntentoFallido(c, AHORA);
      expect(r).toEqual({ intentosFallidos: i, bloqueadoHasta: null, bloqueadaAhora: false });
      c = { ...c, intentosFallidos: r.intentosFallidos };
    }
    const quinto = registrarIntentoFallido(c, AHORA);
    expect(quinto.bloqueadaAhora).toBe(true);
    expect(quinto.bloqueadoHasta?.getTime()).toBe(AHORA.getTime() + 15 * 60_000);
    const trasVencer = registrarIntentoFallido({ ...activa, intentosFallidos: 4, bloqueadoHasta: new Date(AHORA.getTime() - 1) }, AHORA);
    expect(trasVencer.intentosFallidos).toBe(1);
  });

  it('evalúa ventanas horarias en la zona de la empresa', () => {
    expect(horaLocal(AHORA, 'America/Bogota')).toEqual({ diaSemana: 4, hhmm: '10:00' });
    const jueves = [{ diaSemana: 4, inicio: '06:00', fin: '20:00' }];
    const viernes = [{ diaSemana: 5, inicio: '06:00', fin: '20:00' }];
    expect(dentroDeHorario([jueves], AHORA, 'America/Bogota')).toBe(true);
    expect(dentroDeHorario([viernes], AHORA, 'America/Bogota')).toBe(false);
    expect(dentroDeHorario([viernes, []], AHORA, 'America/Bogota')).toBe(true); // un rol sin horario no restringe
    expect(dentroDeHorario([], AHORA, 'America/Bogota')).toBe(true);
    expect(dentroDeHorario([[{ diaSemana: 4, inicio: '06:00', fin: '10:00' }]], AHORA, 'America/Bogota')).toBe(false); // fin exclusivo
  });
});

describe('Sesión', () => {
  it('combina permisos de varios roles con el alcance más amplio', () => {
    const p = combinarPermisos([
      { codigo: 'catalogo:leer', alcance: 'PROPIO' },
      { codigo: 'catalogo:leer', alcance: 'GLOBAL' },
      { codigo: 'catalogo:leer', alcance: 'SUCURSAL' },
      { codigo: 'caja:crear', alcance: 'PROPIO' },
    ]);
    expect(p).toEqual({ 'catalogo:leer': 'GLOBAL', 'caja:crear': 'PROPIO' });
    expect(tienePermiso({ permisos: p }, 'caja:crear')).toBe(true);
    expect(tienePermiso({ permisos: p }, 'caja:aprobar')).toBe(false);
    expect(tieneCapacidad({ capacidades: ['campo:ver_costos'] }, 'campo:ver_costos')).toBe(true);
  });
});