'use client';

import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Check, Copy, KeyRound, ShieldCheck, Smartphone } from 'lucide-react';
import { EstadoTotp, InscripcionTotpPendiente, CodigoTotp } from '@nohemi/contracts';
import { Alerta, Badge, Boton, Campo, Card } from '@nohemi/ui';
import { ErrorApi, api } from '@/lib/api';

type Paso =
  | { readonly paso: 'cargando' }
  | { readonly paso: 'estado'; readonly estado: EstadoTotp; readonly recienInscrito?: boolean }
  | { readonly paso: 'clave'; readonly estado: EstadoTotp }
  | { readonly paso: 'qr'; readonly estado: EstadoTotp; readonly pendiente: InscripcionTotpPendiente };

const hora = (iso: string) => new Intl.DateTimeFormat('es-CO', { hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

/** RF-01 · Inscripción del PIN dinámico (TOTP) del supervisor en su aplicación autenticadora. */
export function InscripcionTotp() {
  const [estado, setEstado] = useState<Paso>({ paso: 'cargando' });
  const [clave, setClave] = useState('');
  const [codigo, setCodigo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [copiado, setCopiado] = useState(false);

  const cargar = useCallback(async () => {
    try {
      setEstado({ paso: 'estado', estado: await api('/auth/totp', { esquema: EstadoTotp }) });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No fue posible consultar el PIN dinámico');
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  if (estado.paso === 'cargando') {
    return error ? <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{error}</Alerta> : <p className="text-[13px] text-nh-muted">Consultando…</p>;
  }
  if (!estado.estado.esSupervisor) {
    return (
      <Card
        icono={<ShieldCheck size={20} strokeWidth={1.75} />}
        titulo="PIN dinámico de supervisor"
        descripcion="Su usuario no está habilitado como supervisor. Un administrador debe habilitarlo antes de inscribir un PIN dinámico."
      />
    );
  }

  const iniciar = async (e: FormEvent) => {
    e.preventDefault();
    if (!clave) return setError('Ingrese su contraseña');
    setError(null);
    setEnviando(true);
    try {
      const pendiente = await api('/auth/totp/inscripcion', { metodo: 'POST', cuerpo: { clave }, esquema: InscripcionTotpPendiente });
      setEstado({ paso: 'qr', estado: estado.estado, pendiente });
      setCodigo('');
    } catch (err) {
      setError(err instanceof ErrorApi && err.codigo === 'CREDENCIALES_INVALIDAS' ? 'La contraseña no es correcta.' : err instanceof Error ? err.message : 'Error');
    } finally {
      setClave('');
      setEnviando(false);
    }
  };

  const confirmar = async (e: FormEvent) => {
    e.preventDefault();
    const c = CodigoTotp.safeParse(codigo);
    if (!c.success) return setError(c.error.issues[0]?.message ?? 'Código inválido');
    setError(null);
    setEnviando(true);
    try {
      await api('/auth/totp/confirmar', { metodo: 'POST', cuerpo: { codigo: c.data } });
      setEstado({ paso: 'estado', estado: { esSupervisor: true, inscrito: true }, recienInscrito: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No fue posible confirmar el código');
      if (err instanceof ErrorApi && err.codigo === 'PIN_BLOQUEADO') setEstado({ paso: 'estado', estado: estado.estado });
      setCodigo('');
    } finally {
      setEnviando(false);
    }
  };

  const copiar = async (texto: string) => {
    try {
      await navigator.clipboard.writeText(texto.replace(/ /g, ''));
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 2000);
    } catch {
      // Portapapeles no disponible (HTTP sin localhost): el secreto sigue visible para copiarlo a mano
    }
  };

  return (
    <Card
      icono={<Smartphone size={20} strokeWidth={1.75} />}
      titulo="PIN dinámico de supervisor"
      descripcion="Código de 6 dígitos que cambia cada 30 segundos en su teléfono. Con él autoriza en la caja anulaciones, descuentos y liberación de cupos sin que el cajero cierre su sesión."
      extra={estado.estado.inscrito ? <Badge tono="exito">Activo</Badge> : <Badge tono="alerta">Sin inscribir</Badge>}
    >
      <div className="space-y-4">
        {error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{error}</Alerta>}

        {estado.paso === 'estado' && (
          <>
            {estado.recienInscrito && (
              <Alerta tono="exito" icono={<Check size={15} />}>
                PIN dinámico activo. Úselo con su usuario en el diálogo «Autorización de supervisor».
              </Alerta>
            )}
            <Boton
              variante={estado.estado.inscrito ? 'secundario' : 'primario'}
              icono={<KeyRound size={15} />}
              onClick={() => {
                setError(null);
                setEstado({ paso: 'clave', estado: estado.estado });
              }}
            >
              {estado.estado.inscrito ? 'Reinscribir (teléfono nuevo)' : 'Inscribir PIN dinámico'}
            </Boton>
            {estado.estado.inscrito && (
              <p className="text-[12px] text-nh-muted">Al reinscribir, el código del teléfono anterior deja de funcionar en cuanto confirme el nuevo.</p>
            )}
          </>
        )}

        {estado.paso === 'clave' && (
          <form onSubmit={(e) => void iniciar(e)} noValidate className="max-w-sm space-y-3">
            <Campo
              etiqueta="Confirme su contraseña"
              type="password"
              autoComplete="current-password"
              autoFocus
              value={clave}
              onChange={(e) => setClave(e.target.value)}
            />
            <div className="flex gap-2">
              <Boton type="submit" cargando={enviando}>
                Continuar
              </Boton>
              <Boton variante="fantasma" onClick={() => setEstado({ paso: 'estado', estado: estado.estado })} disabled={enviando}>
                Cancelar
              </Boton>
            </div>
          </form>
        )}

        {estado.paso === 'qr' && (
          <div className="grid gap-5 md:grid-cols-[auto_minmax(0,1fr)]">
            <div className="space-y-2">
              <img src={estado.pendiente.qr} alt="Código QR para la aplicación autenticadora" width={220} height={220} className="rounded-md" />
              <p className="text-center text-[11px] text-nh-muted">Válido hasta las {hora(estado.pendiente.expiraEn)}</p>
            </div>
            <div className="space-y-4">
              <ol className="list-decimal space-y-1.5 pl-4 text-[13px] text-nh-text">
                <li>Abra Google Authenticator, Microsoft Authenticator u otra app compatible.</li>
                <li>Agregue una cuenta escaneando el código QR.</li>
                <li>Escriba abajo el código de 6 dígitos que aparece en la app.</li>
              </ol>
              <div>
                <p className="mb-1 text-[12px] text-nh-muted">¿No puede escanear? Ingrese esta clave manualmente:</p>
                <div className="flex items-center gap-2">
                  <code className="min-w-0 flex-1 truncate rounded border border-nh-border bg-nh-canvas px-2 py-1.5 font-mono text-[12px] text-nh-strong">
                    {estado.pendiente.secreto}
                  </code>
                  <Boton variante="secundario" icono={copiado ? <Check size={14} /> : <Copy size={14} />} onClick={() => void copiar(estado.pendiente.secreto)}>
                    {copiado ? 'Copiada' : 'Copiar'}
                  </Boton>
                </div>
              </div>
              <form onSubmit={(e) => void confirmar(e)} noValidate className="max-w-xs space-y-3">
                <Campo
                  etiqueta="Código de la aplicación"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  maxLength={6}
                  placeholder="000000"
                  value={codigo}
                  className="[&_input]:text-center [&_input]:font-mono [&_input]:text-lg [&_input]:tracking-[0.5em] [&_input]:tabular-nums"
                  onChange={(e) => setCodigo(e.target.value.replace(/\D/g, '').slice(0, 6))}
                />
                <div className="flex gap-2">
                  <Boton type="submit" cargando={enviando} icono={<ShieldCheck size={15} />}>
                    Confirmar
                  </Boton>
                  <Boton variante="fantasma" onClick={() => setEstado({ paso: 'estado', estado: estado.estado })} disabled={enviando}>
                    Cancelar
                  </Boton>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}