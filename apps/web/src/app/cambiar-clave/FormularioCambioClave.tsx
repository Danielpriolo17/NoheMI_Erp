'use client';

import { type FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Check, Circle, Info } from 'lucide-react';
import { CambioClaveSolicitud } from '@nohemi/contracts';
import { Alerta, Boton, Campo, cn } from '@nohemi/ui';
import { PantallaCarga } from '@/components/sesion/PantallaCarga';
import { ErrorApi, api } from '@/lib/api';
import { useSesion } from '@/lib/sesion/SesionProvider';

type CampoClave = 'actual' | 'nueva' | 'confirmacion';

function Requisito({ cumple, texto }: { cumple: boolean; texto: string }) {
  return (
    <li className={cn('flex items-center gap-2', cumple ? 'text-nh-success' : 'text-nh-muted')}>
      {cumple ? <Check size={13} aria-hidden /> : <Circle size={13} aria-hidden />}
      <span>{texto}</span>
      <span className="sr-only">{cumple ? '(cumple)' : '(pendiente)'}</span>
    </li>
  );
}

export function FormularioCambioClave() {
  const { sesion, marcarAnonimo, cerrar } = useSesion();
  const router = useRouter();
  const [valores, setValores] = useState<Record<CampoClave, string>>({ actual: '', nueva: '', confirmacion: '' });
  const [errores, setErrores] = useState<Partial<Record<CampoClave, string>>>({});
  const [errorGeneral, setErrorGeneral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  // Única redirección de salida: tras cambiar la clave vuelve al login con el aviso correspondiente
  useEffect(() => {
    if (sesion.estado !== 'anonimo') return;
    router.replace(sesion.motivo === 'clave_cambiada' ? '/login?motivo=clave_cambiada' : '/login?siguiente=/cambiar-clave');
  }, [sesion, router]);

  if (sesion.estado !== 'autenticado') return <PantallaCarga mensaje="Verificando sesión…" />;
  const obligatorio = sesion.sesion.usuario.debeCambiarClave;

  const n = valores.nueva;
  const tipos = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(n)).length;
  const cambiar = (campo: CampoClave) => (e: { target: { value: string } }) => setValores((v) => ({ ...v, [campo]: e.target.value }));

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setErrorGeneral(null);
    const datos = CambioClaveSolicitud.safeParse(valores);
    if (!datos.success) {
      setErrores(Object.fromEntries(datos.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    if (datos.data.nueva.toLowerCase().includes(sesion.sesion.usuario.username)) {
      setErrores({ nueva: 'La contraseña no puede contener su nombre de usuario' });
      return;
    }
    setErrores({});
    setEnviando(true);
    try {
      await api('/auth/cambiar-clave', { metodo: 'POST', cuerpo: datos.data });
      marcarAnonimo('clave_cambiada');
    } catch (error) {
      if (error instanceof ErrorApi && error.codigo === 'CREDENCIALES_INVALIDAS') setErrores({ actual: 'La contraseña actual no es correcta' });
      else if (error instanceof ErrorApi && error.campos?.length) {
        setErrores(Object.fromEntries(error.campos.map((c) => [c.ruta, c.mensaje])));
      } else setErrorGeneral(error instanceof Error ? error.message : 'No fue posible cambiar la contraseña');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <form onSubmit={(e) => void enviar(e)} noValidate className="space-y-4">
      {obligatorio && (
        <Alerta tono="alerta" icono={<Info size={15} />}>
          Por seguridad debe reemplazar la contraseña inicial antes de usar el sistema.
        </Alerta>
      )}
      {errorGeneral && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{errorGeneral}</Alerta>}

      <Campo etiqueta="Contraseña actual" type="password" autoComplete="current-password" autoFocus value={valores.actual} onChange={cambiar('actual')} error={errores.actual} />
      <Campo etiqueta="Nueva contraseña" type="password" autoComplete="new-password" value={valores.nueva} onChange={cambiar('nueva')} error={errores.nueva} />
      <ul className="space-y-1 text-[12px]" aria-label="Requisitos de la contraseña">
        <Requisito cumple={n.length >= 12} texto="Mínimo 12 caracteres" />
        <Requisito cumple={tipos >= 3} texto="3 de 4: minúsculas, mayúsculas, números, símbolos" />
        <Requisito cumple={n.length > 0 && !n.toLowerCase().includes(sesion.sesion.usuario.username)} texto="No contiene su nombre de usuario" />
      </ul>
      <Campo
        etiqueta="Confirmar nueva contraseña"
        type="password"
        autoComplete="new-password"
        value={valores.confirmacion}
        onChange={cambiar('confirmacion')}
        error={errores.confirmacion}
      />

      <Boton type="submit" cargando={enviando} className="w-full">
        Cambiar contraseña
      </Boton>
      <div className="flex justify-between text-[12px]">
        {!obligatorio && (
          <button type="button" onClick={() => router.back()} className="text-nh-muted hover:text-nh-text">
            Volver
          </button>
        )}
        <button type="button" onClick={() => void cerrar('salida')} className="ml-auto text-nh-muted hover:text-nh-text">
          Cerrar sesión
        </button>
      </div>
      <p className="text-[12px] text-nh-muted">Al cambiarla se cerrarán sus sesiones abiertas en todos los equipos.</p>
    </form>
  );
}