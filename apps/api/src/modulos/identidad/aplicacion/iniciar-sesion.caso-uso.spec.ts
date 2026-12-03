import type { Entorno } from '../../../config/entorno';
import type { EventoAuditable, RegistroAuditoria } from '../../auditoria/auditoria.puerto';
import type { SesionUsuario } from '../dominio/sesion';
import { IniciarSesion } from './iniciar-sesion.caso-uso';
import type { AlmacenSesiones, AutorizacionUsuario, CredencialesUsuario, DatosSesion, Hasher, TerminalAcceso, UsuarioRepositorio } from './puertos';

const AHORA = new Date('2026-12-03T15:00:00Z');
const ENTORNO = { ZONA_HORARIA: 'America/Bogota', SESION_INACTIVIDAD_MIN: 15, SESION_MAXIMA_HORAS: 12 } as Entorno;

function montar(over: { usuario?: CredencialesUsuario | null; autorizacion?: AutorizacionUsuario; terminal?: TerminalAcceso | null } = {}) {
  const usuario: CredencialesUsuario | null =
    over.usuario === undefined
      ? { id: 'u1', username: 'caja1', nombre: 'Cajera Uno', passwordHash: 'H', estado: 'ACTIVO', intentosFallidos: 0, bloqueadoHasta: null, esSupervisor: false, debeCambiarClave: false }
      : over.usuario;
  const fallos: { intentos: number; hasta: Date | null }[] = [];
  const accesos: string[] = [];
  const eventos: EventoAuditable[] = [];
  let simulaciones = 0;
  const repo: UsuarioRepositorio = {
    buscarCredenciales: async () => usuario,
    guardarIntentoFallido: async (_id, intentos, hasta) => void fallos.push({ intentos, hasta }),
    registrarAccesoExitoso: async (id) => void accesos.push(id),
    cargarAutorizacion: async () =>
      over.autorizacion ?? {
        roles: [{ codigo: 'CAJERO', ventanas: [] }],
        asignaciones: [
          { codigo: 'caja:crear', alcance: 'GLOBAL', tipo: 'ACCION' },
          { codigo: 'campo:ver_costos', alcance: 'GLOBAL', tipo: 'CAMPO' },
        ],
        sucursales: ['s1'],
      },
    buscarTerminal: async () => (over.terminal === undefined ? null : over.terminal),
  };
  const sesiones: AlmacenSesiones = {
    crear: async (d: DatosSesion) => ({ token: 'tok', sesion: { ...d, sesionId: 'h' } as SesionUsuario }),
    obtenerYRenovar: async () => null,
    revocar: async () => undefined,
    revocarTodasDelUsuario: async () => 0,
  };
  const hasher: Hasher = { verificar: async (_h, p) => p === 'correcta', simularVerificacion: async () => void simulaciones++ };
  const auditoria: RegistroAuditoria = { registrar: async (e) => void eventos.push(e), verificarCadena: async () => ({ integra: true, primeraSecuenciaRota: null }) };
  const caso = new IniciarSesion(repo, sesiones, hasher, auditoria, { ahora: () => AHORA }, ENTORNO);
  return { caso, fallos, accesos, eventos, simulaciones: () => simulaciones };
}

const cmd = (o: Partial<{ password: string; terminal: string }> = {}) => ({ username: 'caja1', password: 'correcta', ip: '10.0.0.5', ...o });

describe('IniciarSesion (ROP)', () => {
  it('crea la sesión con permisos, capacidades y expiraciones', async () => {
    const m = montar();
    const r = await m.caso.ejecutar(cmd());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.sesion.permisos).toEqual({ 'caja:crear': 'GLOBAL' });
    expect(r.value.sesion.capacidades).toEqual(['campo:ver_costos']);
    expect(r.value.sesion.inactividadSegundos).toBe(900);
    expect(r.value.sesion.expiraAbsolutaEn).toBe('2026-12-04T03:00:00.000Z');
    expect(m.accesos).toEqual(['u1']);
    expect(m.eventos.map((e) => e.accion)).toEqual(['LOGIN']);
  });

  it('usuario inexistente: mismo error genérico y verificación simulada (anti-enumeración)', async () => {
    const m = montar({ usuario: null });
    const r = await m.caso.ejecutar(cmd());
    expect(r.ok ? null : r.error.codigo).toBe('CREDENCIALES_INVALIDAS');
    expect(m.simulaciones()).toBe(1);
    expect(m.eventos[0]?.valorNuevo).toEqual({ motivo: 'usuario_inexistente', username: 'caja1' });
  });

  it('clave incorrecta registra el fallo; el quinto bloquea y se audita', async () => {
    const m = montar();
    expect((await m.caso.ejecutar(cmd({ password: 'mala' }))).ok).toBe(false);
    expect(m.fallos).toEqual([{ intentos: 1, hasta: null }]);
    const m5 = montar({
      usuario: { id: 'u1', username: 'caja1', nombre: 'C', passwordHash: 'H', estado: 'ACTIVO', intentosFallidos: 4, bloqueadoHasta: null, esSupervisor: false, debeCambiarClave: false },
    });
    const r = await m5.caso.ejecutar(cmd({ password: 'mala' }));
    expect(r.ok ? null : r.error.codigo).toBe('CUENTA_BLOQUEADA');
    expect(m5.eventos.map((e) => e.accion)).toEqual(['LOGIN_FALLIDO', 'USUARIO_BLOQUEADO']);
  });

  it('cuenta en bloqueo temporal no verifica la contraseña real', async () => {
    const m = montar({
      usuario: { id: 'u1', username: 'caja1', nombre: 'C', passwordHash: 'H', estado: 'ACTIVO', intentosFallidos: 0, bloqueadoHasta: new Date(AHORA.getTime() + 60_000), esSupervisor: false, debeCambiarClave: false },
    });
    const r = await m.caso.ejecutar(cmd());
    expect(r.ok ? null : r.error.codigo).toBe('CUENTA_BLOQUEADA');
    expect(m.simulaciones()).toBe(1);
  });

  it('rechaza usuarios sin roles y fuera de horario', async () => {
    const sinRoles = await montar({ autorizacion: { roles: [], asignaciones: [], sucursales: [] } }).caso.ejecutar(cmd());
    expect(sinRoles.ok ? null : sinRoles.error.codigo).toBe('SIN_ROLES');
    const fuera = await montar({
      autorizacion: { roles: [{ codigo: 'CAJERO', ventanas: [{ diaSemana: 5, inicio: '06:00', fin: '20:00' }] }], asignaciones: [], sucursales: [] },
    }).caso.ejecutar(cmd());
    expect(fuera.ok ? null : fuera.error.codigo).toBe('FUERA_DE_HORARIO');
  });

  it('valida la terminal: existente, activa y de una sucursal autorizada; aplica su inactividad', async () => {
    const t = { id: 't1', codigo: 'CAJA-01', sucursalId: 's1', inactividadMinutos: 3, activa: true };
    const ok = await montar({ terminal: t }).caso.ejecutar(cmd({ terminal: 'CAJA-01' }));
    expect(ok.ok && ok.value.sesion.inactividadSegundos).toBe(180);
    expect(ok.ok && ok.value.sesion.terminal).toEqual({ id: 't1', codigo: 'CAJA-01' });
    for (const terminal of [null, { ...t, activa: false }, { ...t, sucursalId: 'otra' }]) {
      const r = await montar({ terminal }).caso.ejecutar(cmd({ terminal: 'CAJA-01' }));
      expect(r.ok ? null : r.error.codigo).toBe('TERMINAL_INVALIDA');
    }
  });
});