'use client';

import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Handshake, Save } from 'lucide-react';
import { type ClienteDetalle, CondicionesCliente as EsquemaCondiciones, NOMBRES_SEGMENTO, OpcionesClientes, type SegmentoCliente } from '@nohemi/contracts';
import { Alerta, Badge, Boton, Campo, Card, Selector } from '@nohemi/ui';
import { useRecurso } from '@/hooks/useRecurso';
import { api } from '@/lib/api';
import { formatoPesos, normalizarMonto } from '@/lib/formato';
import { erroresDeApi, erroresPorCampo } from '@/lib/formularios';
import { TONO_SEGMENTO } from '@/lib/precios';
import { listaSugerida } from './FormCliente';

const dato = 'text-[13px] text-nh-strong';
const rotulo = 'text-[11px] uppercase tracking-wider text-nh-muted';

/**
 * RF-12 · Segmento, lista de precios asignada, cupo, plazo, días de gracia y vendedor. Solo
 * cartera los modifica; los demás roles los ven. Cada cambio queda en la bitácora.
 */
export function CondicionesCliente({ cliente, onGuardado }: { cliente: ClienteDetalle; onGuardado: () => void }) {
  const editable = cliente.permisos.editarCondiciones;
  const opciones = useRecurso(editable ? '/ventas/clientes/opciones' : null, OpcionesClientes);
  const [v, setV] = useState({
    segmento: cliente.segmento,
    listaPrecioId: cliente.lista.id,
    cupoCredito: Number(cliente.cupoCredito) > 0 ? cliente.cupoCredito.replace(/\.00$/, '') : '0',
    plazoDias: String(cliente.plazoDias),
    diasGracia: String(cliente.diasGracia),
    vendedorId: cliente.vendedor?.id ?? '',
  });
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [guardado, setGuardado] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const cambiar = <K extends keyof typeof v>(k: K, valor: (typeof v)[K]) => {
    setV((x) => ({ ...x, [k]: valor }));
    setGuardado(false);
  };
  const numeros = (k: 'plazoDias' | 'diasGracia') => (e: { target: { value: string } }) => cambiar(k, e.target.value.replace(/\D/g, ''));

  if (!editable) {
    return (
      <Card icono={<Handshake size={20} strokeWidth={1.75} />} titulo="Condiciones comerciales" descripcion="Las fija cartera.">
        <dl className="grid gap-4 sm:grid-cols-3">
          <div>
            <dt className={rotulo}>Segmento</dt>
            <dd className="mt-1">
              <Badge tono={TONO_SEGMENTO[cliente.segmento]}>{NOMBRES_SEGMENTO[cliente.segmento]}</Badge>
            </dd>
          </div>
          <div>
            <dt className={rotulo}>Lista de precios</dt>
            <dd className={dato}>{cliente.lista.nombre}</dd>
          </div>
          <div>
            <dt className={rotulo}>Vendedor asignado</dt>
            <dd className={dato}>{cliente.vendedor?.nombre ?? '—'}</dd>
          </div>
          <div>
            <dt className={rotulo}>Cupo</dt>
            <dd className={`${dato} font-mono`}>{Number(cliente.cupoCredito) > 0 ? formatoPesos(cliente.cupoCredito) : 'Contado'}</dd>
          </div>
          <div>
            <dt className={rotulo}>Plazo</dt>
            <dd className={`${dato} font-mono`}>{cliente.plazoDias > 0 ? `${cliente.plazoDias} días` : '—'}</dd>
          </div>
          <div>
            <dt className={rotulo}>Días de gracia</dt>
            <dd className={`${dato} font-mono`}>{cliente.plazoDias > 0 ? cliente.diasGracia : '—'}</dd>
          </div>
        </dl>
      </Card>
    );
  }

  const guardar = async () => {
    if (enviando) return;
    setGeneral(null);
    const datos = EsquemaCondiciones.safeParse({
      segmento: v.segmento,
      listaPrecioId: v.listaPrecioId,
      cupoCredito: normalizarMonto(v.cupoCredito) || '0',
      plazoDias: v.plazoDias || '0',
      diasGracia: v.diasGracia || '0',
      vendedorId: v.vendedorId || null,
    });
    if (!datos.success) {
      setErrores(erroresPorCampo(datos.error.issues));
      return;
    }
    setErrores({});
    setEnviando(true);
    try {
      await api(`/ventas/clientes/${cliente.id}/condiciones`, { metodo: 'PUT', cuerpo: datos.data });
      setGuardado(true);
      onGuardado();
    } catch (e) {
      const r = erroresDeApi(e);
      setErrores(r.campos);
      setGeneral(r.general);
    }
    setEnviando(false);
  };
  const listas = opciones.datos?.listas ?? [];

  return (
    <Card icono={<Handshake size={20} strokeWidth={1.75} />} titulo="Condiciones comerciales" descripcion="Sin cupo, el cliente es de contado. La lista se aplica sola al identificarlo en ventas.">
      <div className="space-y-4">
        {general && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{general}</Alerta>}
        {guardado && <Alerta tono="exito" icono={<CheckCircle2 size={15} />}>Condiciones actualizadas.</Alerta>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Selector
            etiqueta="Segmento"
            opciones={(Object.keys(NOMBRES_SEGMENTO) as SegmentoCliente[]).map((x) => ({ valor: x, etiqueta: NOMBRES_SEGMENTO[x] }))}
            value={v.segmento}
            onChange={(e) => {
              const segmento = e.target.value as SegmentoCliente;
              setV((x) => ({ ...x, segmento, listaPrecioId: listaSugerida(segmento, listas) || x.listaPrecioId }));
              setGuardado(false);
            }}
          />
          <Selector
            etiqueta="Lista de precios"
            opciones={
              listas.some((l) => l.id === v.listaPrecioId)
                ? listas.map((l) => ({ valor: l.id, etiqueta: `${l.nombre}${l.predeterminada ? ' (predeterminada)' : ''}` }))
                : [{ valor: cliente.lista.id, etiqueta: cliente.lista.nombre }, ...listas.map((l) => ({ valor: l.id, etiqueta: l.nombre }))]
            }
            value={v.listaPrecioId}
            error={errores.listaPrecioId}
            onChange={(e) => cambiar('listaPrecioId', e.target.value)}
          />
          <Campo etiqueta="Cupo de crédito ($)" inputMode="decimal" value={v.cupoCredito} error={errores.cupoCredito} onChange={(e) => cambiar('cupoCredito', e.target.value)} className="[&_input]:font-mono" />
          <div className="grid grid-cols-2 gap-3">
            <Campo etiqueta="Plazo (días)" inputMode="numeric" value={v.plazoDias} error={errores.plazoDias} onChange={numeros('plazoDias')} className="[&_input]:font-mono" />
            <Campo
              etiqueta="Gracia (días)"
              inputMode="numeric"
              value={v.diasGracia}
              error={errores.diasGracia}
              ayuda="Mora tolerada antes del bloqueo"
              onChange={numeros('diasGracia')}
              className="[&_input]:font-mono"
            />
          </div>
          <Selector
            etiqueta="Vendedor asignado"
            vacia="Sin vendedor asignado"
            opciones={[
              ...(cliente.vendedor && !opciones.datos?.vendedores.some((u) => u.id === cliente.vendedor?.id) ? [{ valor: cliente.vendedor.id, etiqueta: `${cliente.vendedor.nombre} (inactivo)` }] : []),
              ...(opciones.datos?.vendedores ?? []).map((u) => ({ valor: u.id, etiqueta: u.nombre })),
            ]}
            value={v.vendedorId}
            error={errores.vendedorId}
            ayuda="Puede editar la ficha de este cliente"
            onChange={(e) => cambiar('vendedorId', e.target.value)}
            className="sm:col-span-2"
          />
        </div>
        <div className="flex justify-end">
          <Boton icono={<Save size={15} />} cargando={enviando} onClick={() => void guardar()}>
            Guardar condiciones
          </Boton>
        </div>
      </div>
    </Card>
  );
}