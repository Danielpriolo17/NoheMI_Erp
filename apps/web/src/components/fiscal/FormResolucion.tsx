'use client';

import { type FormEvent, useState } from 'react';
import { AlertTriangle, FileBadge } from 'lucide-react';
import { NuevaResolucion, TIPOS_DOCUMENTO, type TipoDocumento } from '@nohemi/contracts';
import { Alerta, Boton, Campo, Dialogo, Selector } from '@nohemi/ui';
import { api } from '@/lib/api';
import { erroresDeApi, erroresPorCampo } from '@/lib/formularios';

const TIPOS_DIAN = (Object.keys(TIPOS_DOCUMENTO) as TipoDocumento[]).filter((t) => TIPOS_DOCUMENTO[t].requiereResolucion);

type Valores = { tipoDocumento: string; numeroResolucion: string; prefijo: string; numeroDesde: string; numeroHasta: string; vigenteDesde: string; vigenteHasta: string };

/** RF-03 · Registro de una resolución de numeración DIAN. */
export function FormResolucion({ onGuardada, onCancelar }: { onGuardada: () => void; onCancelar: () => void }) {
  const [v, setV] = useState<Valores>({ tipoDocumento: 'FACTURA_ELECTRONICA', numeroResolucion: '', prefijo: '', numeroDesde: '1', numeroHasta: '', vigenteDesde: '', vigenteHasta: '' });
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const campo = (k: keyof Valores) => ({
    value: v[k],
    error: errores[k],
    onChange: (e: { target: { value: string } }) => {
      setV((x) => ({ ...x, [k]: e.target.value }));
      setErrores((x) => ({ ...x, [k]: '' }));
    },
  });

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setGeneral(null);
    const datos = NuevaResolucion.safeParse(v);
    if (!datos.success) return setErrores(erroresPorCampo(datos.error.issues));
    setEnviando(true);
    try {
      await api('/fiscal/resoluciones', { metodo: 'POST', cuerpo: datos.data });
      onGuardada();
    } catch (err) {
      const r = erroresDeApi(err);
      setErrores(r.campos);
      setGeneral(r.general);
      setEnviando(false);
    }
  };

  return (
    <Dialogo
      titulo="Nueva resolución DIAN"
      descripcion="Copie los datos exactos de la resolución de numeración autorizada."
      icono={<FileBadge size={18} strokeWidth={1.75} />}
      onCerrar={onCancelar}
      bloqueado={enviando}
      className="sm:max-w-xl"
      pie={
        <>
          <Boton variante="secundario" onClick={onCancelar} disabled={enviando}>
            Cancelar
          </Boton>
          <Boton type="submit" form="form-resolucion" cargando={enviando}>
            Registrar resolución
          </Boton>
        </>
      }
    >
      <form id="form-resolucion" onSubmit={(e) => void enviar(e)} noValidate className="grid gap-4 sm:grid-cols-2">
        {general && (
          <Alerta tono="peligro" icono={<AlertTriangle size={15} />} className="sm:col-span-2">
            {general}
          </Alerta>
        )}
        <Selector
          etiqueta="Documento"
          className="sm:col-span-2"
          opciones={TIPOS_DIAN.map((t) => ({ valor: t, etiqueta: TIPOS_DOCUMENTO[t].titulo }))}
          data-autofocus
          {...campo('tipoDocumento')}
        />
        <Campo etiqueta="Número de resolución" inputMode="numeric" placeholder="18764000000000" {...campo('numeroResolucion')} />
        <Campo etiqueta="Prefijo" placeholder="FE" maxLength={4} className="[&_input]:uppercase" {...campo('prefijo')} />
        <Campo etiqueta="Desde el número" inputMode="numeric" {...campo('numeroDesde')} />
        <Campo etiqueta="Hasta el número" inputMode="numeric" {...campo('numeroHasta')} />
        <Campo etiqueta="Vigente desde" type="date" {...campo('vigenteDesde')} />
        <Campo etiqueta="Vigente hasta" type="date" {...campo('vigenteHasta')} />
        <p className="text-[12px] text-nh-muted sm:col-span-2">
          Una vez registrada no se puede modificar ni borrar (solo inactivar). Recibirá alertas al consumir el 85 % del rango y 15 días antes del vencimiento.
        </p>
      </form>
    </Dialogo>
  );
}