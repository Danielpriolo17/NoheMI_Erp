'use client';

import { type FormEvent, useMemo, useState } from 'react';
import { AlertTriangle, ListOrdered } from 'lucide-react';
import {
  type AlcanceConsecutivo, NuevoConsecutivo, type Resolucion, type Sucursal, TIPOS_DOCUMENTO, type Terminal, type TipoDocumento, requiereResolucion,
} from '@nohemi/contracts';
import { Alerta, Boton, Campo, Dialogo, Selector } from '@nohemi/ui';
import { api } from '@/lib/api';
import { fechaCorta, formatoEntero } from '@/lib/formato';
import { erroresDeApi, erroresPorCampo } from '@/lib/formularios';

const ALCANCES: readonly { valor: AlcanceConsecutivo; etiqueta: string }[] = [
  { valor: 'TERMINAL', etiqueta: 'Una terminal (sub-rango propio, recomendado para contingencia)' },
  { valor: 'SUCURSAL', etiqueta: 'Toda una sucursal' },
  { valor: 'GLOBAL', etiqueta: 'Todas las sucursales' },
];

interface Props {
  resoluciones: readonly Resolucion[];
  sucursales: readonly Sucursal[];
  terminales: readonly Terminal[];
  onGuardado: () => void;
  onCancelar: () => void;
}

/** RF-03 / RF-04 · Asigna numeración a una terminal, una sucursal o a todas. */
export function FormConsecutivo({ resoluciones, sucursales, terminales, onGuardado, onCancelar }: Props) {
  const [v, setV] = useState({
    tipoDocumento: 'TIRILLA_POS' as TipoDocumento,
    resolucionId: '',
    prefijo: '',
    alcance: 'TERMINAL' as AlcanceConsecutivo,
    sucursalId: '',
    terminalId: '',
    rangoDesde: '',
    rangoHasta: '',
    siguiente: '',
  });
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const conResolucion = requiereResolucion(v.tipoDocumento);
  const vigentes = useMemo(
    () => resoluciones.filter((r) => r.estado === 'ACTIVO' && r.tipoDocumento === v.tipoDocumento && r.diasRestantes >= 0),
    [resoluciones, v.tipoDocumento],
  );
  const resolucion = vigentes.find((r) => r.id === v.resolucionId);

  const cambiar = (k: keyof typeof v, valor: string) => {
    setV((x) => {
      const n = { ...x, [k]: valor };
      if (k === 'tipoDocumento') n.resolucionId = '';
      // Al elegir resolución se propone su rango completo (editable para sub-rangos por terminal)
      if (k === 'resolucionId') {
        const r = resoluciones.find((y) => y.id === valor);
        if (r) Object.assign(n, { rangoDesde: String(r.numeroDesde), rangoHasta: String(r.numeroHasta) });
      }
      return n;
    });
    setErrores((x) => ({ ...x, [k]: '' }));
  };
  const campo = (k: keyof typeof v) => ({ value: v[k], error: errores[k], onChange: (e: { target: { value: string } }) => cambiar(k, e.target.value) });

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setGeneral(null);
    const datos = NuevoConsecutivo.safeParse({
      tipoDocumento: v.tipoDocumento,
      alcance: v.alcance,
      rangoDesde: v.rangoDesde,
      rangoHasta: v.rangoHasta,
      ...(conResolucion ? (v.resolucionId ? { resolucionId: v.resolucionId } : {}) : { prefijo: v.prefijo }),
      ...(v.alcance === 'SUCURSAL' && v.sucursalId ? { sucursalId: v.sucursalId } : {}),
      ...(v.alcance === 'TERMINAL' && v.terminalId ? { terminalId: v.terminalId } : {}),
      ...(v.siguiente.trim() ? { siguiente: v.siguiente } : {}),
    });
    if (!datos.success) return setErrores(erroresPorCampo(datos.error.issues));
    setEnviando(true);
    try {
      await api('/fiscal/consecutivos', { metodo: 'POST', cuerpo: datos.data });
      onGuardado();
    } catch (err) {
      const r = erroresDeApi(err);
      setErrores(r.campos);
      setGeneral(r.general);
      setEnviando(false);
    }
  };

  return (
    <Dialogo
      titulo="Nuevo consecutivo"
      descripcion="Numeración estricta, sin saltos: cada número se consume solo cuando el documento se guarda."
      icono={<ListOrdered size={18} strokeWidth={1.75} />}
      onCerrar={onCancelar}
      bloqueado={enviando}
      className="sm:max-w-xl"
      pie={
        <>
          <Boton variante="secundario" onClick={onCancelar} disabled={enviando}>
            Cancelar
          </Boton>
          <Boton type="submit" form="form-consecutivo" cargando={enviando}>
            Crear consecutivo
          </Boton>
        </>
      }
    >
      <form id="form-consecutivo" onSubmit={(e) => void enviar(e)} noValidate className="grid gap-4 sm:grid-cols-2">
        {general && (
          <Alerta tono="peligro" icono={<AlertTriangle size={15} />} className="sm:col-span-2">
            {general}
          </Alerta>
        )}
        <Selector
          etiqueta="Documento"
          className="sm:col-span-2"
          data-autofocus
          opciones={(Object.keys(TIPOS_DOCUMENTO) as TipoDocumento[]).map((t) => ({ valor: t, etiqueta: TIPOS_DOCUMENTO[t].titulo }))}
          {...campo('tipoDocumento')}
        />
        {conResolucion ? (
          <Selector
            etiqueta="Resolución DIAN"
            className="sm:col-span-2"
            vacia={vigentes.length ? 'Seleccione…' : 'No hay resoluciones vigentes para este documento'}
            opciones={vigentes.map((r) => ({
              valor: r.id,
              etiqueta: `${r.numeroResolucion} · ${r.prefijo} ${formatoEntero(r.numeroDesde)}–${formatoEntero(r.numeroHasta)} · hasta ${fechaCorta(r.vigenteHasta)}`,
            }))}
            {...campo('resolucionId')}
          />
        ) : (
          <Campo etiqueta="Prefijo" placeholder="REM" maxLength={4} className="[&_input]:uppercase sm:col-span-2" {...campo('prefijo')} />
        )}
        <Selector etiqueta="Alcance" className="sm:col-span-2" opciones={ALCANCES} {...campo('alcance')} />
        {v.alcance === 'TERMINAL' && (
          <Selector
            etiqueta="Terminal"
            className="sm:col-span-2"
            vacia="Seleccione…"
            opciones={terminales.filter((t) => t.estado === 'ACTIVO').map((t) => ({ valor: t.id, etiqueta: `${t.codigo} · ${t.nombre} (${t.sucursal.nombre})` }))}
            {...campo('terminalId')}
          />
        )}
        {v.alcance === 'SUCURSAL' && (
          <Selector
            etiqueta="Sucursal"
            className="sm:col-span-2"
            vacia="Seleccione…"
            opciones={sucursales.map((s) => ({ valor: s.id, etiqueta: `${s.codigo} · ${s.nombre}` }))}
            {...campo('sucursalId')}
          />
        )}
        <Campo etiqueta="Desde el número" inputMode="numeric" {...campo('rangoDesde')} />
        <Campo etiqueta="Hasta el número" inputMode="numeric" {...campo('rangoHasta')} />
        <Campo
          etiqueta="Próximo número a emitir (opcional)"
          inputMode="numeric"
          className="sm:col-span-2"
          ayuda="Si migra desde otro sistema, el número que sigue al último que usó. Vacío = el inicio del rango."
          {...campo('siguiente')}
        />
        {resolucion && (
          <p className="text-[12px] text-nh-muted sm:col-span-2">
            Para repartir la resolución entre cajas, asigne a cada terminal un sub-rango distinto dentro de {formatoEntero(resolucion.numeroDesde)}–
            {formatoEntero(resolucion.numeroHasta)}.
          </p>
        )}
      </form>
    </Dialogo>
  );
}