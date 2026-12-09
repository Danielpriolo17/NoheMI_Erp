'use client';

import { type FormEvent, useState } from 'react';
import { AlertTriangle, Ruler } from 'lucide-react';
import { NuevaUnidad } from '@nohemi/contracts';
import { Alerta, Boton, Campo, Dialogo, Selector } from '@nohemi/ui';
import { api } from '@/lib/api';
import { erroresDeApi, erroresPorCampo } from '@/lib/formularios';

interface Props {
  onGuardada: () => void;
  onCancelar: () => void;
}

/** RF-06 · Unidad de medida. No se edita: los factores de conversión y el Kardex dependen de ella. */
export function FormUnidad({ onGuardada, onCancelar }: Props) {
  const [v, setV] = useState({ codigo: '', nombre: '', decimales: '0' });
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const texto = (k: 'codigo' | 'nombre') => ({
    value: v[k],
    error: errores[k],
    onChange: (e: { target: { value: string } }) => {
      setV((x) => ({ ...x, [k]: e.target.value }));
      setErrores((x) => Object.fromEntries(Object.entries(x).filter(([c]) => c !== k)));
    },
  });

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setGeneral(null);
    const datos = NuevaUnidad.safeParse(v);
    if (!datos.success) return setErrores(erroresPorCampo(datos.error.issues));
    setEnviando(true);
    try {
      await api('/catalogo/unidades', { metodo: 'POST', cuerpo: datos.data });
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
      titulo="Nueva unidad de medida"
      descripcion="El código y los decimales no cambian después de creada."
      icono={<Ruler size={18} strokeWidth={1.75} />}
      onCerrar={onCancelar}
      bloqueado={enviando}
      pie={
        <>
          <Boton variante="secundario" onClick={onCancelar} disabled={enviando}>
            Cancelar
          </Boton>
          <Boton type="submit" form="form-unidad" cargando={enviando}>
            Crear unidad
          </Boton>
        </>
      }
    >
      <form id="form-unidad" onSubmit={(e) => void enviar(e)} noValidate className="grid gap-4 sm:grid-cols-2">
        {general && (
          <Alerta tono="peligro" icono={<AlertTriangle size={15} />} className="sm:col-span-2">
            {general}
          </Alerta>
        )}
        <Campo etiqueta="Código" placeholder="BULTO" maxLength={10} className="[&_input]:font-mono [&_input]:uppercase" data-autofocus {...texto('codigo')} />
        <Campo etiqueta="Nombre" placeholder="Bulto" maxLength={40} {...texto('nombre')} />
        <Selector
          etiqueta="Decimales permitidos"
          className="sm:col-span-2"
          ayuda="Cantidades fraccionables: metros de cable (2), kilos de puntilla (3)."
          opciones={[0, 1, 2, 3, 4].map((d) => ({ valor: String(d), etiqueta: d === 0 ? '0 · solo enteros' : `${d} · ${(0).toFixed(d).replace('.', ',')}` }))}
          value={v.decimales}
          error={errores.decimales}
          onChange={(e) => setV((x) => ({ ...x, decimales: e.target.value }))}
        />
      </form>
    </Dialogo>
  );
}