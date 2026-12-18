'use client';

import { type FormEvent, useState } from 'react';
import { AlertTriangle, KeyRound, ShieldCheck, Smartphone, UserRound } from 'lucide-react';
import {
  ACCIONES_SUPERVISADAS, type AprobacionEmitida, AprobacionEmitida as EsquemaAprobacion, type CodigoAccionSupervisada,
  type MetodoAutorizacion, SolicitudAutorizacion,
} from '@nohemi/contracts';
import { Alerta, Boton, Campo, Dialogo, Kbd, cn } from '@nohemi/ui';
import { ErrorApi, api } from '@/lib/api';
import { useSesionActiva } from '@/lib/sesion/SesionProvider';

export interface PeticionAutorizacion {
  readonly accion: CodigoAccionSupervisada;
  readonly recursoTipo?: string;
  readonly recursoId?: string;
  /** Datos exactos que se aprueban; la operación posterior debe enviar el mismo contexto. */
  readonly contexto?: Readonly<Record<string, unknown>>;
  /** Motivo sugerido (editable por el solicitante). */
  readonly motivo?: string;
  /** Resumen legible de lo que se autoriza (p. ej. "Descuento de 18 % sobre $ 450.000"). */
  readonly resumen?: string;
}

type CampoForm = 'motivo' | 'supervisor' | 'credencial';

const METODOS: readonly { id: MetodoAutorizacion; titulo: string; icono: typeof Smartphone }[] = [
  { id: 'TOTP', titulo: 'PIN dinámico', icono: Smartphone },
  { id: 'CLAVE', titulo: 'Contraseña', icono: KeyRound },
];

/** Primer mensaje de cada campo (el más relevante: "Ingrese…" antes que "inválido"). */
function erroresPorCampo(issues: readonly { path: readonly PropertyKey[]; message: string }[]): Partial<Record<CampoForm, string>> {
  const r: Partial<Record<string, string>> = {};
  for (const i of issues) r[String(i.path[0])] ??= i.message;
  return r;
}

function mensajeError(e: unknown): string {
  if (!(e instanceof ErrorApi)) return 'No fue posible validar la autorización.';
  if (e.codigo === 'SIN_CONEXION') return 'No hay conexión con el servidor. Verifique la red.';
  if (e.codigo === 'AUTORIZACION_RECHAZADA' && typeof e.detalle?.intentosRestantes === 'number') {
    return `${e.message}. Intentos restantes: ${e.detalle.intentosRestantes}.`;
  }
  return e.message;
}

/**
 * RF-01 · Autorización emergente en pantalla: el supervisor se identifica en la terminal
 * del cajero sin cerrar su sesión. 100 % operable con teclado (Enter autoriza, Esc cancela).
 */
export function ModalAutorizacion({
  peticion,
  onAprobada,
  onCancelar,
}: {
  peticion: PeticionAutorizacion;
  onAprobada: (a: AprobacionEmitida) => void;
  onCancelar: () => void;
}) {
  const sesion = useSesionActiva();
  const accion = ACCIONES_SUPERVISADAS[peticion.accion];
  const [motivo, setMotivo] = useState(peticion.motivo ?? '');
  const [supervisor, setSupervisor] = useState('');
  const [metodo, setMetodo] = useState<MetodoAutorizacion>('TOTP');
  const [credencial, setCredencial] = useState('');
  const [errores, setErrores] = useState<Partial<Record<CampoForm, string>>>({});
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const limpiar = (campo: CampoForm) => setErrores((e) => (e[campo] ? { ...e, [campo]: undefined } : e));

  const cambiarMetodo = (m: MetodoAutorizacion) => {
    setMetodo(m);
    setCredencial('');
    setErrores((e) => ({ ...e, credencial: undefined }));
  };

  const enviar = async (e?: FormEvent) => {
    e?.preventDefault();
    setErrorGeneral(null);
    const datos = SolicitudAutorizacion.safeParse({
      accion: peticion.accion,
      ...(peticion.recursoTipo ? { recursoTipo: peticion.recursoTipo } : {}),
      ...(peticion.recursoId ? { recursoId: peticion.recursoId } : {}),
      contexto: peticion.contexto ?? {},
      motivo,
      supervisor,
      metodo,
      credencial,
    });
    if (!datos.success) {
      setErrores(erroresPorCampo(datos.error.issues));
      return;
    }
    setErrores({});
    setEnviando(true);
    try {
      onAprobada(await api('/autorizaciones', { metodo: 'POST', cuerpo: datos.data, esquema: EsquemaAprobacion }));
    } catch (error) {
      if (error instanceof ErrorApi && error.campos?.length) setErrores(erroresPorCampo(error.campos.map((c) => ({ path: [c.ruta], message: c.mensaje }))));
      else setErrorGeneral(mensajeError(error));
      setCredencial('');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Dialogo
      titulo="Autorización de supervisor"
      descripcion={accion.titulo}
      icono={<ShieldCheck size={18} strokeWidth={1.75} />}
      onCerrar={onCancelar}
      bloqueado={enviando}
      pie={
        <>
          <span className="mr-auto hidden items-center gap-1.5 text-[11px] text-nh-muted sm:flex">
            <Kbd>Enter</Kbd> autorizar <Kbd>Esc</Kbd> cancelar
          </span>
          <Boton variante="secundario" onClick={onCancelar} disabled={enviando}>
            Cancelar
          </Boton>
          <Boton type="submit" form="form-autorizacion" cargando={enviando} icono={<ShieldCheck size={15} />}>
            Autorizar
          </Boton>
        </>
      }
    >
      <form id="form-autorizacion" onSubmit={(e) => void enviar(e)} noValidate className="space-y-4">
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-md border border-nh-border bg-nh-canvas px-3 py-2.5 text-[12px]">
          <dt className="text-nh-muted">Acción</dt>
          <dd className="truncate font-medium text-nh-strong">{accion.titulo}</dd>
          {peticion.recursoId && (
            <>
              <dt className="text-nh-muted">Documento</dt>
              <dd className="truncate font-mono text-nh-text">{peticion.recursoTipo ? `${peticion.recursoTipo} ` : ''}{peticion.recursoId}</dd>
            </>
          )}
          {peticion.resumen && (
            <>
              <dt className="text-nh-muted">Detalle</dt>
              <dd className="text-nh-text">{peticion.resumen}</dd>
            </>
          )}
          <dt className="text-nh-muted">Solicita</dt>
          <dd className="truncate text-nh-text">
            {sesion.usuario.nombre}
            {sesion.terminal && <span className="font-mono text-nh-muted"> · {sesion.terminal.codigo}</span>}
          </dd>
        </dl>

        {errorGeneral && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{errorGeneral}</Alerta>}

        <Campo
          etiqueta="Motivo"
          value={motivo}
          maxLength={250}
          onChange={(e) => {
            setMotivo(e.target.value);
            limpiar('motivo');
          }}
          error={errores.motivo}
          placeholder="Ej. Cliente desistió de la compra"
          {...(peticion.motivo ? {} : { 'data-autofocus': true })}
        />

        <div>
          <p id="metodo-autorizacion" className="mb-1.5 text-[12px] font-medium text-nh-text">
            Método
          </p>
          <div role="radiogroup" aria-labelledby="metodo-autorizacion" className="grid grid-cols-2 gap-1 rounded-md border border-nh-border bg-nh-canvas p-1">
            {METODOS.map((m) => {
              const activo = metodo === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={activo}
                  tabIndex={activo ? 0 : -1}
                  onClick={() => cambiarMetodo(m.id)}
                  onKeyDown={(e) => {
                    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
                      e.preventDefault();
                      cambiarMetodo(m.id === 'TOTP' ? 'CLAVE' : 'TOTP');
                      (e.currentTarget.parentElement?.querySelector(`[aria-checked="false"]`) as HTMLElement | null)?.focus();
                    }
                  }}
                  className={cn(
                    'flex h-8 items-center justify-center gap-2 rounded text-[12px] font-medium transition-colors',
                    activo ? 'bg-nh-active text-nh-primary-bright' : 'text-nh-muted hover:text-nh-text',
                  )}
                >
                  <m.icono size={14} aria-hidden /> {m.titulo}
                </button>
              );
            })}
          </div>
        </div>

        <Campo
          etiqueta="Usuario del supervisor"
          value={supervisor}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          icono={<UserRound size={15} />}
          onChange={(e) => {
            setSupervisor(e.target.value);
            limpiar('supervisor');
          }}
          error={errores.supervisor}
          {...(peticion.motivo ? { 'data-autofocus': true } : {})}
        />

        {metodo === 'TOTP' ? (
          <Campo
            key="totp"
            etiqueta="PIN dinámico (6 dígitos)"
            value={credencial}
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            placeholder="000000"
            className="[&_input]:text-center [&_input]:font-mono [&_input]:text-lg [&_input]:tracking-[0.5em] [&_input]:tabular-nums"
            onChange={(e) => {
              setCredencial(e.target.value.replace(/\D/g, '').slice(0, 6));
              limpiar('credencial');
            }}
            error={errores.credencial}
            ayuda="Código que muestra la aplicación autenticadora del supervisor."
          />
        ) : (
          <Campo
            key="clave"
            etiqueta="Contraseña del supervisor"
            type="password"
            autoComplete="off"
            value={credencial}
            icono={<KeyRound size={15} />}
            onChange={(e) => {
              setCredencial(e.target.value);
              limpiar('credencial');
            }}
            error={errores.credencial}
          />
        )}
      </form>
    </Dialogo>
  );
}