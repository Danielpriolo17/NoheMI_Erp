'use client';

import { type FormEvent, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertTriangle, Info, LockKeyhole, Monitor, UserRound } from 'lucide-react';
import { LoginSolicitud } from '@nohemi/contracts';
import { Alerta, Boton, Campo } from '@nohemi/ui';
import { ErrorApi } from '@/lib/api';
import { useSesion } from '@/lib/sesion/SesionProvider';

const CLAVE_TERMINAL = 'nh:terminal';

const AVISOS: Record<string, string> = {
  inactividad: 'La sesión se cerró por inactividad.',
  expirada: 'Su sesión expiró. Ingrese de nuevo.',
  clave_cambiada: 'Contraseña actualizada. Ingrese con su nueva contraseña.',
};

/** Solo rutas internas: evita redirecciones abiertas a sitios externos. */
const destinoSeguro = (v: string | null): string => (v && v.startsWith('/') && !v.startsWith('//') ? v : '/');

function mensajeError(e: unknown): string {
  if (!(e instanceof ErrorApi)) return 'No fue posible iniciar sesión.';
  switch (e.codigo) {
    case 'CREDENCIALES_INVALIDAS':
      return 'Usuario o contraseña incorrectos.';
    case 'CUENTA_BLOQUEADA':
      return typeof e.detalle?.minutosRestantes === 'number'
        ? `Cuenta bloqueada por intentos fallidos. Intente de nuevo en ${e.detalle.minutosRestantes} min.`
        : e.message;
    case 'SIN_CONEXION':
      return 'No hay conexión con el servidor. Verifique la red.';
    default:
      return e.message;
  }
}

export function FormularioLogin() {
  const { sesion, iniciar } = useSesion();
  const router = useRouter();
  const params = useSearchParams();
  const siguiente = destinoSeguro(params.get('siguiente'));
  const aviso = AVISOS[params.get('motivo') ?? ''];

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [terminal, setTerminal] = useState('');
  const [errores, setErrores] = useState<Partial<Record<'username' | 'password' | 'terminal', string>>>({});
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  // La terminal se recuerda por equipo (cada caja POS conserva su código)
  useEffect(() => {
    try {
      setTerminal(localStorage.getItem(CLAVE_TERMINAL) ?? '');
    } catch {
      // almacenamiento no disponible: se ingresa manualmente
    }
  }, []);

  useEffect(() => {
    if (sesion.estado === 'autenticado') router.replace(sesion.sesion.usuario.debeCambiarClave ? '/cambiar-clave' : siguiente);
  }, [sesion, router, siguiente]);

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setErrorGeneral(null);
    const datos = LoginSolicitud.safeParse({ username, password, ...(terminal.trim() ? { terminal: terminal.trim().toUpperCase() } : {}) });
    if (!datos.success) {
      setErrores(Object.fromEntries(datos.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrores({});
    setEnviando(true);
    try {
      await iniciar(datos.data);
      try {
        if (datos.data.terminal) localStorage.setItem(CLAVE_TERMINAL, datos.data.terminal);
        else localStorage.removeItem(CLAVE_TERMINAL);
      } catch {
        // sin almacenamiento local
      }
    } catch (error) {
      setErrorGeneral(mensajeError(error));
      if (error instanceof ErrorApi && error.codigo === 'TERMINAL_INVALIDA') setErrores({ terminal: 'Terminal no válida para su sucursal' });
      setPassword('');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <form onSubmit={(e) => void enviar(e)} noValidate className="space-y-4">
      {aviso && !errorGeneral && <Alerta tono="info" icono={<Info size={15} />}>{aviso}</Alerta>}
      {errorGeneral && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{errorGeneral}</Alerta>}

      <Campo
        etiqueta="Usuario"
        name="username"
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        autoFocus
        icono={<UserRound size={15} />}
        value={username}
        onChange={(e) => setUsername(e.target.value)}
        error={errores.username}
      />
      <Campo
        etiqueta="Contraseña"
        name="password"
        type="password"
        autoComplete="current-password"
        icono={<LockKeyhole size={15} />}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        error={errores.password}
      />
      <Campo
        etiqueta="Terminal (opcional)"
        name="terminal"
        placeholder="Ej. CAJA-01"
        autoCapitalize="characters"
        spellCheck={false}
        icono={<Monitor size={15} />}
        value={terminal}
        onChange={(e) => setTerminal(e.target.value)}
        error={errores.terminal}
        ayuda="Solo en cajas y equipos registrados. Se recuerda en este equipo."
      />
      <Boton type="submit" cargando={enviando} className="w-full">
        {enviando ? 'Verificando…' : 'Ingresar'}
      </Boton>
    </form>
  );
}