'use client';

import { type FormEvent, useState } from 'react';
import { AlertTriangle, Tag } from 'lucide-react';
import { EdicionMarca, type Marca, NuevaMarca } from '@nohemi/contracts';
import { Alerta, Boton, Campo, Dialogo, Selector } from '@nohemi/ui';
import { api } from '@/lib/api';
import { erroresDeApi, erroresPorCampo } from '@/lib/formularios';

interface Props {
  /** null = nueva marca. */
  marca: Marca | null;
  onGuardada: () => void;
  onCancelar: () => void;
}

/** RF-05 · Marca del fabricante (se usa en la búsqueda y en los reportes de rentabilidad). */
export function FormMarca({ marca, onGuardada, onCancelar }: Props) {
  const [nombre, setNombre] = useState(marca?.nombre ?? '');
  const [estado, setEstado] = useState<'ACTIVO' | 'INACTIVO'>(marca?.estado ?? 'ACTIVO');
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setGeneral(null);
    const datos = marca ? EdicionMarca.safeParse({ nombre, estado }) : NuevaMarca.safeParse({ nombre });
    if (!datos.success) return setErrores(erroresPorCampo(datos.error.issues));
    setEnviando(true);
    try {
      await api(marca ? `/catalogo/marcas/${marca.id}` : '/catalogo/marcas', { metodo: marca ? 'PUT' : 'POST', cuerpo: datos.data });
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
      titulo={marca ? 'Editar marca' : 'Nueva marca'}
      descripcion={marca && marca.productos > 0 ? `Renombrarla actualiza la búsqueda de sus ${marca.productos} productos.` : 'Fabricante o marca comercial.'}
      icono={<Tag size={18} strokeWidth={1.75} />}
      onCerrar={onCancelar}
      bloqueado={enviando}
      pie={
        <>
          <Boton variante="secundario" onClick={onCancelar} disabled={enviando}>
            Cancelar
          </Boton>
          <Boton type="submit" form="form-marca" cargando={enviando}>
            {marca ? 'Guardar cambios' : 'Crear marca'}
          </Boton>
        </>
      }
    >
      <form id="form-marca" onSubmit={(e) => void enviar(e)} noValidate className="space-y-4">
        {general && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{general}</Alerta>}
        <Campo
          etiqueta="Nombre"
          placeholder="Pavco"
          maxLength={80}
          data-autofocus
          value={nombre}
          error={errores.nombre}
          onChange={(e) => {
            setNombre(e.target.value);
            setErrores({});
          }}
        />
        {marca && (
          <Selector
            etiqueta="Estado"
            opciones={[
              { valor: 'ACTIVO', etiqueta: 'Activa' },
              { valor: 'INACTIVO', etiqueta: 'Inactiva (no se asigna a productos nuevos)' },
            ]}
            value={estado}
            onChange={(e) => setEstado(e.target.value as 'ACTIVO' | 'INACTIVO')}
          />
        )}
      </form>
    </Dialogo>
  );
}