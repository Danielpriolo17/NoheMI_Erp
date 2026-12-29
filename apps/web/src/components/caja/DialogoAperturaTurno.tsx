'use client';

import { useState } from 'react';
import { KeyRound, LockOpen } from 'lucide-react';
import { AperturaTurno, type EstadoCaja, TurnoCaja, contextoAperturaTurno } from '@nohemi/contracts';
import { Alerta, AreaTexto, Boton, Campo, Dialogo } from '@nohemi/ui';
import { api } from '@/lib/api';
import { useAutorizacionSupervisor } from '@/lib/autorizacion/AutorizacionProvider';
import { formatoPesos, normalizarMonto } from '@/lib/formato';
import { erroresDeApi, erroresPorCampo } from '@/lib/formularios';

/**
 * RF-18 · Apertura del turno: el cajero cuenta la base que recibe y el supervisor que la entrega
 * confirma con su clave o código en esta misma caja. La autorización queda atada a la terminal y
 * al valor exacto.
 */
export function DialogoAperturaTurno({ caja, onCerrar, onAbierto }: { caja: EstadoCaja; onCerrar: () => void; onAbierto: (t: TurnoCaja) => void }) {
  const solicitarAutorizacion = useAutorizacionSupervisor();
  const [base, setBase] = useState(String(Math.round(Number(caja.baseSugerida))));
  const [observaciones, setObservaciones] = useState('');
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const terminal = caja.terminal;

  const abrir = async () => {
    if (enviando || !terminal) return;
    setError(null);
    const valor = normalizarMonto(base);
    if (Number(valor) > Number(caja.baseMaxima)) {
      setErrores({ baseInicial: `Máximo ${formatoPesos(caja.baseMaxima)}` });
      return;
    }
    // Se valida antes de llamar al supervisor; la autorización completa el formulario
    const previo = AperturaTurno.pick({ baseInicial: true, observaciones: true }).safeParse({ baseInicial: valor, observaciones });
    if (!previo.success) {
      setErrores(erroresPorCampo(previo.error.issues));
      return;
    }
    setErrores({});
    setEnviando(true);
    const a = await solicitarAutorizacion({
      accion: 'caja:entregar_base',
      recursoTipo: 'terminal',
      recursoId: terminal.id,
      contexto: contextoAperturaTurno(terminal.id, previo.data.baseInicial),
      motivo: `Entrega de base para abrir la caja ${terminal.codigo}`,
      resumen: `${terminal.codigo} · base ${formatoPesos(previo.data.baseInicial)}`,
    });
    if (!a) {
      setEnviando(false);
      return;
    }
    try {
      const t = await api('/caja/turno', { metodo: 'POST', cuerpo: { ...previo.data, aprobacionId: a.id }, esquema: TurnoCaja });
      onAbierto(t);
    } catch (e) {
      const r = erroresDeApi(e);
      setErrores(r.campos);
      setError(r.general ?? 'No fue posible abrir el turno');
      setEnviando(false);
    }
  };

  return (
    <Dialogo
      icono={<LockOpen size={18} />}
      titulo={`Abrir turno en ${terminal?.codigo ?? 'la caja'}`}
      descripcion="Cuente la base en efectivo que recibe. Quien la entrega confirmará con su clave o código de supervisor."
      onCerrar={onCerrar}
      bloqueado={enviando}
      pie={
        <>
          <Boton variante="secundario" onClick={onCerrar} disabled={enviando}>
            Cancelar
          </Boton>
          <Boton icono={<KeyRound size={15} />} onClick={() => void abrir()} cargando={enviando}>
            Pedir autorización y abrir
          </Boton>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Alerta tono="peligro">{error}</Alerta>}
        <Campo
          etiqueta="Base inicial en efectivo ($)"
          data-autofocus
          inputMode="decimal"
          value={base}
          error={errores.baseInicial}
          ayuda={`Sugerida ${formatoPesos(caja.baseSugerida)} · máximo ${formatoPesos(caja.baseMaxima)}`}
          onChange={(e) => setBase(e.target.value)}
          onFocus={(e) => e.target.select()}
          className="[&_input]:font-mono [&_input]:text-lg"
        />
        <AreaTexto
          etiqueta="Observaciones (opcional)"
          rows={2}
          value={observaciones}
          error={errores.observaciones}
          placeholder="Ej.: base en billetes de $10.000 y monedas de $500"
          onChange={(e) => setObservaciones(e.target.value)}
        />
      </div>
    </Dialogo>
  );
}