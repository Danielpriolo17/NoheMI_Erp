'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Ban, CheckCircle2, ClipboardCheck, ClipboardList, EyeOff, FileText, Printer, ScanBarcode, ShieldCheck } from 'lucide-react';
import {
  AnulacionConteo, AprobacionConteo, ConteoDetalle, type LineaConteoCiclico, type MotivoDiferencia, NOMBRES_MOTIVO_DIFERENCIA,
} from '@nohemi/contracts';
import { Alerta, AreaTexto, Badge, Boton, Card, KpiRow, cn } from '@nohemi/ui';
import { Cargando } from '@/components/comun/Cargando';
import { DialogoConfirmacion } from '@/components/comun/DialogoConfirmacion';
import { Migas } from '@/components/comun/Migas';
import { useRecurso } from '@/hooks/useRecurso';
import { api } from '@/lib/api';
import { notificarCambioAlertas } from '@/lib/alertas/eventos';
import { formatoPorcentaje } from '@/lib/catalogo';
import { normalizarNumero } from '@/lib/compras';
import { ESTADOS_CONTEO, TONO_CLASE, contando, tipoDiferencia } from '@/lib/conteos';
import { formatoEntero, formatoPesos } from '@/lib/formato';
import { erroresDeApi } from '@/lib/formularios';
import { formatoCantidadInv, formatoCosto, formatoFechaHora } from '@/lib/inventario';
import { useSesion } from '@/lib/sesion/SesionProvider';

const th = 'px-2 py-2 text-left font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-top first:pl-4 last:pr-4';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MOTIVOS = Object.keys(NOMBRES_MOTIVO_DIFERENCIA) as MotivoDiferencia[];

const avisoInicial = (creado: boolean, ronda: string | undefined) => {
  if (creado) return 'Corte hecho: el saldo de cada producto quedó congelado. El equipo ya puede contar desde el colector o la planilla.';
  if (ronda === 'cerrada') return 'Conteo terminado: queda por aprobar en gerencia.';
  const n = ronda?.startsWith('reconteo-') ? Number(ronda.slice(9)) : 0;
  if (!n) return null;
  return n === 1
    ? '1 producto superó la tolerancia y pasa a reconteo. Debe recontarlo una persona distinta de quien contó primero.'
    : `${n} productos superaron la tolerancia y pasan a reconteo. Debe recontarlos una persona distinta de quien contó primero.`;
};

/** RF-11 · Conteo cíclico: avance, comparativo contra el teórico, aprobación con motivo e IRA. */
export function DetalleConteo({ id, creado, ronda }: { id: string; creado: boolean; ronda?: string | undefined }) {
  const { tienePermiso, usuarioId } = useSesion();
  const conteo = useRecurso(UUID.test(id) ? `/inventario/conteos/${id}` : null, ConteoDetalle);
  const [aviso, setAviso] = useState<string | null>(() => avisoInicial(creado, ronda));
  const [motivos, setMotivos] = useState<Record<string, MotivoDiferencia>>({});
  const [costos, setCostos] = useState<Record<string, string>>({});
  const [justificacion, setJustificacion] = useState('');
  const [errorAprobacion, setErrorAprobacion] = useState<string | null>(null);
  const [aprobar, setAprobar] = useState(false);
  const [anular, setAnular] = useState(false);
  const [motivoAnulacion, setMotivoAnulacion] = useState('');
  const [errorAnulacion, setErrorAnulacion] = useState<string | undefined>();

  useEffect(() => {
    if (creado || ronda) window.history.replaceState(null, '', window.location.pathname);
  }, [creado, ronda]);

  if (!UUID.test(id) || (conteo.error && !conteo.datos)) {
    return (
      <div className="mx-auto max-w-xl pt-10">
        <Card icono={<ClipboardList size={20} strokeWidth={1.75} />} titulo="Conteo no encontrado" descripcion={conteo.error ?? 'La dirección no corresponde a un conteo.'} />
      </div>
    );
  }
  const c = conteo.datos;
  if (!c) return <Cargando mensaje="Cargando conteo…" />;

  const est = ESTADOS_CONTEO[c.estado];
  const abierto = contando(c.estado) || c.estado === 'PENDIENTE_APROBACION';
  const porAprobar = c.estado === 'PENDIENTE_APROBACION' && !c.ciega;
  const tienePermisoAprobar = tienePermiso('traslados:aprobar') && tienePermiso('ajustes:aprobar');
  const impedimento = c.creadoPorId === usuarioId ? 'Usted programó este conteo' : c.contadoresIds.includes(usuarioId ?? '') ? 'Usted participó en el conteo' : null;
  const puedeAprobar = porAprobar && tienePermisoAprobar && !impedimento;
  const conCostos = c.valorNeto !== undefined && c.valorNeto !== null;
  const conDiferencia = c.lineasDetalle.filter((l) => tipoDiferencia(l) !== 'NINGUNA');
  const sinCosto = conDiferencia.filter((l) => tipoDiferencia(l) === 'SOBRANTE' && l.costoUnitario !== undefined && Number(l.costoUnitario) === 0);
  const ajustesPrevistos = new Set(conDiferencia.flatMap((l) => (tipoDiferencia(l) === 'FALTANTE' ? [motivos[l.id] ?? '?', ...(l.seriesSobrantes?.length ? ['ERROR_DIGITACION'] : [])] : ['ERROR_DIGITACION']))).size;

  const revisarAprobacion = () => {
    const d = AprobacionConteo.safeParse({
      justificacion,
      motivos: Object.entries(motivos).map(([lineaId, motivo]) => ({ lineaId, motivo })),
      costos: sinCosto.filter((l) => costos[l.id]).map((l) => ({ productoId: l.producto.id, costoUnitario: normalizarNumero(costos[l.id] ?? '') })),
    });
    const faltaMotivo = conDiferencia.find((l) => tipoDiferencia(l) === 'FALTANTE' && !motivos[l.id]);
    const faltaCosto = sinCosto.find((l) => !costos[l.id]);
    if (!d.success) return setErrorAprobacion(d.error.issues[0]?.message ?? 'Revise la aprobación');
    if (faltaMotivo) return setErrorAprobacion(`Indique el motivo del faltante de ${faltaMotivo.producto.sku}`);
    if (faltaCosto) return setErrorAprobacion(`Asigne el costo unitario del sobrante de ${faltaCosto.producto.sku}: no tiene costo promedio`);
    setErrorAprobacion(null);
    setAprobar(true);
  };
  const ejecutarAprobacion = async () => {
    const d = AprobacionConteo.parse({
      justificacion,
      motivos: Object.entries(motivos).map(([lineaId, motivo]) => ({ lineaId, motivo })),
      costos: sinCosto.map((l) => ({ productoId: l.producto.id, costoUnitario: normalizarNumero(costos[l.id] ?? '') })),
    });
    try {
      await api(`/inventario/conteos/${c.id}/aprobar`, { metodo: 'POST', cuerpo: d });
    } catch (e) {
      throw new Error(erroresDeApi(e).general ?? 'No fue posible aprobar el conteo');
    }
    setAprobar(false);
    setAviso(`${c.numero} aprobado: las diferencias quedaron ajustadas en el Kardex.`);
    notificarCambioAlertas();
    await conteo.recargar();
  };
  const ejecutarAnulacion = async () => {
    const v = AnulacionConteo.safeParse({ motivo: motivoAnulacion });
    if (!v.success) {
      setErrorAnulacion(v.error.issues[0]?.message);
      throw new Error('Revise el motivo');
    }
    try {
      await api(`/inventario/conteos/${c.id}/anular`, { metodo: 'POST', cuerpo: v.data });
    } catch (e) {
      throw new Error(erroresDeApi(e).general ?? 'No fue posible anular el conteo');
    }
    setAnular(false);
    setAviso(`${c.numero} anulado: no afectó el inventario.`);
    notificarCambioAlertas();
    await conteo.recargar();
  };

  const final = (l: LineaConteoCiclico) => (l.requiereReconteo ? l.conteo2 : (l.conteo1 ?? null));
  const teorico = (l: LineaConteoCiclico) => (l.requiereReconteo ? (l.teorico2 ?? null) : (l.teorico1 ?? null));
  const estadoCiego = (l: LineaConteoCiclico) => {
    if (c.estado === 'EN_RECONTEO' && l.requiereReconteo) return l.conteo2Por ? `Recontado por ${l.conteo2Por.nombre}` : 'Por recontar';
    if (l.conteo1Por) return `Contado por ${l.conteo1Por.nombre}`;
    return l.requiereReconteo ? 'En reconteo' : 'Por contar';
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Inventario y Compras', href: '/inventario' }, { titulo: 'Conteos cíclicos', href: '/inventario/conteos' }, { titulo: c.numero }]} />
      <header className="flex flex-wrap items-start gap-3">
        <div className="min-w-64 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm font-semibold text-nh-primary-bright">{c.numero}</span>
            <Badge tono={est.tono}>{est.etiqueta}</Badge>
            {c.urgente && <Badge tono="peligro">Urgente</Badge>}
          </div>
          <h1 className="mt-0.5 text-xl font-semibold text-nh-strong">
            {c.bodega.nombre} <span className="text-nh-muted">· {c.bodega.sucursal}</span>
          </h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">
            {c.alcance} · corte {formatoFechaHora(c.corteEn)} por {c.creadoPor.nombre}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {contando(c.estado) && (
            <a href={`/imprimir/conteo/${c.id}`} target="_blank" rel="noopener" className="inline-flex">
              <Boton variante="secundario" icono={<Printer size={15} />} tabIndex={-1}>
                Planilla
              </Boton>
            </a>
          )}
          {c.estado === 'APROBADO' && conCostos && (
            <a href={`/imprimir/comprobante-ajuste/${c.id}`} target="_blank" rel="noopener" className="inline-flex">
              <Boton variante="secundario" icono={<FileText size={15} />} tabIndex={-1}>
                Comprobante contable
              </Boton>
            </a>
          )}
          {abierto && tienePermiso('traslados:aprobar') && (
            <Boton variante="peligro" icono={<Ban size={15} />} onClick={() => setAnular(true)}>
              Anular
            </Boton>
          )}
          {contando(c.estado) && tienePermiso('traslados:crear') && (
            <Link href={`/inventario/conteos/${c.id}/contar`} className="inline-flex">
              <Boton icono={<ScanBarcode size={15} />} tabIndex={-1}>
                {c.estado === 'EN_RECONTEO' ? 'Recontar' : 'Contar'}
              </Boton>
            </Link>
          )}
        </div>
      </header>

      {aviso && <Alerta tono="exito" icono={<CheckCircle2 size={15} />}>{aviso}</Alerta>}
      {contando(c.estado) && (
        <Alerta tono="info" icono={<EyeOff size={15} />}>
          Conteo ciego: mientras se cuenta nadie ve el saldo del sistema ni las diferencias. Aparecen al terminar, para quien aprueba.
        </Alerta>
      )}
      {c.estado === 'PENDIENTE_APROBACION' && c.ciega && (
        <Alerta tono="info" icono={<ShieldCheck size={15} />}>
          Conteo terminado: gerencia revisa las diferencias y las aprueba con su motivo.
        </Alerta>
      )}
      {porAprobar && tienePermisoAprobar && impedimento && (
        <Alerta tono="alerta" icono={<ShieldCheck size={15} />}>
          {impedimento}: lo aprueba otra persona de gerencia (segregación de funciones).
        </Alerta>
      )}
      {c.observacion && <Alerta tono="peligro" icono={<Ban size={15} />}>Anulado: {c.observacion}</Alerta>}

      <KpiRow
        items={[
          { etiqueta: 'Productos', valor: formatoEntero(c.lineas) },
          ...(contando(c.estado)
            ? [
                { etiqueta: c.estado === 'EN_RECONTEO' ? 'Recontados' : 'Contados', valor: `${formatoEntero(c.contadas)} / ${formatoEntero(c.estado === 'EN_RECONTEO' ? c.aReconteo : c.lineas)}` },
                ...(c.estado === 'EN_RECONTEO' ? [{ etiqueta: 'A reconteo', valor: formatoEntero(c.aReconteo) }] : []),
              ]
            : []),
          ...(c.ira !== null ? [{ etiqueta: 'Exactitud (IRA)', valor: formatoPorcentaje(c.ira) }] : []),
          ...(conCostos && !c.ciega
            ? [
                { etiqueta: 'Sobrantes', valor: formatoPesos(c.valorSobrantes ?? '0') },
                { etiqueta: 'Faltantes', valor: formatoPesos(c.valorFaltantes ?? '0') },
                { etiqueta: 'Neto', valor: formatoPesos(c.valorNeto ?? '0') },
              ]
            : []),
        ]}
      />

      <Card icono={<ClipboardCheck size={20} strokeWidth={1.75} />} titulo={c.ciega ? 'Productos del conteo' : 'Comparativo contra el sistema'} descripcion={c.ciega ? undefined : 'Teórico = saldo congelado al corte más los movimientos hasta el momento en que se contó.'}>
        <div className="-mx-4 overflow-x-auto">
          <table className={cn('w-full text-[12px] tabular-nums', c.ciega ? 'min-w-640px' : 'min-w-1080px')}>
            <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
              <tr>
                <th scope="col" className={th}>Producto</th>
                <th scope="col" className={th}>Clase</th>
                {c.ciega ? (
                  <th scope="col" className={th}>Estado</th>
                ) : (
                  <>
                    <th scope="col" className={cn(th, 'text-right')}>Congelado</th>
                    <th scope="col" className={cn(th, 'text-right')}>Teórico</th>
                    <th scope="col" className={cn(th, 'text-right')}>Conteo 1</th>
                    <th scope="col" className={cn(th, 'text-right')}>Reconteo</th>
                    <th scope="col" className={cn(th, 'text-right')}>Diferencia</th>
                    <th scope="col" className={cn(th, 'text-right')}>Tol.</th>
                    {conCostos && <th scope="col" className={cn(th, 'text-right')}>Valor</th>}
                    <th scope="col" className={th}>Motivo</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-nh-border">
              {c.lineasDetalle.map((l) => {
                const tipo = tipoDiferencia(l);
                const dif = Number(l.diferencia ?? 0);
                return (
                  <tr key={l.id} className="text-nh-text">
                    <td className={cn(td, 'max-w-300px')}>
                      <p className="flex flex-wrap items-center gap-1.5">
                        {l.ubicacion && <span className="font-mono text-[11px] text-nh-primary-bright">{l.ubicacion}</span>}
                        <span className="font-mono font-semibold text-nh-strong">{l.producto.sku}</span>
                        {l.agregada && <Badge tono="primario">Encontrado</Badge>}
                      </p>
                      <p className="truncate text-[11px] text-nh-muted">{l.producto.nombre}</p>
                      {(l.seriesFaltantes?.length ?? 0) > 0 && <p className="font-mono text-[10px] text-nh-danger">Faltan: {l.seriesFaltantes?.join(', ')}</p>}
                      {(l.seriesSobrantes?.length ?? 0) > 0 && <p className="font-mono text-[10px] text-nh-success">Sobran: {l.seriesSobrantes?.join(', ')}</p>}
                    </td>
                    <td className={td}>{l.clase ? <Badge tono={TONO_CLASE[l.clase]}>{l.clase}</Badge> : <span className="text-nh-muted">—</span>}</td>
                    {c.ciega ? (
                      <td className={cn(td, 'text-nh-muted')}>{estadoCiego(l)}</td>
                    ) : (
                      <>
                        <td className={cn(td, 'text-right font-mono')}>{formatoCantidadInv(l.congelado ?? 0)}</td>
                        <td className={cn(td, 'text-right font-mono')}>{teorico(l) === null ? '—' : formatoCantidadInv(teorico(l) ?? 0)}</td>
                        <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>
                          {l.conteo1 == null ? '—' : formatoCantidadInv(l.conteo1)}
                          {l.conteo1Por && <span className="block font-sans text-[10px] text-nh-muted">{l.conteo1Por.nombre}</span>}
                        </td>
                        <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>
                          {l.requiereReconteo ? (l.conteo2 === null ? <span className="text-nh-warning">pendiente</span> : formatoCantidadInv(l.conteo2)) : '—'}
                          {l.conteo2Por && <span className="block font-sans text-[10px] text-nh-muted">{l.conteo2Por.nombre}</span>}
                        </td>
                        <td className={cn(td, 'whitespace-nowrap text-right font-mono font-semibold', dif < 0 ? 'text-nh-danger' : dif > 0 ? 'text-nh-success' : 'text-nh-muted')}>
                          {l.diferencia == null ? '—' : `${dif > 0 ? '+' : ''}${formatoCantidadInv(l.diferencia)}`}
                          {l.exacta === false && <span className="block font-sans text-[10px] font-normal text-nh-warning">fuera de tolerancia</span>}
                        </td>
                        <td className={cn(td, 'text-right font-mono text-nh-muted')}>{l.producto.controlaSerie ? 'serie' : `${Number(l.tolerancia ?? 0)} %`}</td>
                        {conCostos && (
                          <td className={cn(td, 'whitespace-nowrap text-right font-mono')}>
                            {l.valorDiferencia == null || Number(l.valorDiferencia) === 0 ? '—' : formatoPesos(l.valorDiferencia)}
                            {final(l) !== null && l.costoUnitario && tipo !== 'NINGUNA' && <span className="block text-[10px] text-nh-muted">@ {formatoCosto(l.costoUnitario)}</span>}
                          </td>
                        )}
                        <td className={cn(td, 'min-w-170px')}>
                          {tipo === 'NINGUNA' ? (
                            <span className="text-nh-muted">—</span>
                          ) : puedeAprobar && tipo === 'FALTANTE' ? (
                            <>
                              <label htmlFor={`motivo-${l.id}`} className="sr-only">
                                Motivo del faltante de {l.producto.sku}
                              </label>
                              <select
                                id={`motivo-${l.id}`}
                                value={motivos[l.id] ?? ''}
                                onChange={(e) => setMotivos((m) => ({ ...m, [l.id]: e.target.value as MotivoDiferencia }))}
                                className="h-8 w-full rounded border border-nh-border bg-nh-canvas px-2 text-[12px] text-nh-strong outline-none focus:border-nh-primary-bright"
                              >
                                <option value="">Motivo…</option>
                                {MOTIVOS.map((m) => (
                                  <option key={m} value={m}>
                                    {NOMBRES_MOTIVO_DIFERENCIA[m]}
                                  </option>
                                ))}
                              </select>
                              {(l.seriesSobrantes?.length ?? 0) > 0 && <span className="text-[10px] text-nh-muted">Sobrantes: error de digitación</span>}
                            </>
                          ) : puedeAprobar && sinCosto.includes(l) ? (
                            <>
                              <span className="block text-[11px] text-nh-muted">Error de digitación · sin costo promedio</span>
                              <label htmlFor={`costo-${l.id}`} className="sr-only">
                                Costo unitario de {l.producto.sku}
                              </label>
                              <input
                                id={`costo-${l.id}`}
                                inputMode="decimal"
                                placeholder="Costo unitario"
                                value={costos[l.id] ?? ''}
                                onChange={(e) => setCostos((x) => ({ ...x, [l.id]: e.target.value }))}
                                className="mt-1 h-8 w-full rounded border border-nh-border bg-nh-canvas px-2 text-right font-mono text-[12px] text-nh-strong outline-none focus:border-nh-primary-bright"
                              />
                            </>
                          ) : (
                            <span>{l.motivo ? NOMBRES_MOTIVO_DIFERENCIA[l.motivo] : tipo === 'SOBRANTE' ? 'Error de digitación' : <span className="text-nh-muted">Por definir</span>}</span>
                          )}
                        </td>
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      {puedeAprobar && (
        <Card icono={<ShieldCheck size={20} strokeWidth={1.75} />} titulo="Aprobar y ajustar" descripcion="Cada motivo genera un ajuste aprobado que mueve el Kardex al costo promedio vigente. No se puede deshacer.">
          <div className="space-y-3">
            {conDiferencia.length === 0 && <p className="text-[13px] text-nh-success">El físico coincide con el sistema en todos los productos: no se genera ningún ajuste.</p>}
            <AreaTexto
              etiqueta="Justificación de las diferencias"
              rows={3}
              maxLength={500}
              value={justificacion}
              placeholder="Qué se revisó y por qué se aceptan las diferencias"
              onChange={(e) => setJustificacion(e.target.value)}
            />
            {errorAprobacion && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{errorAprobacion}</Alerta>}
            <Boton icono={<ShieldCheck size={15} />} onClick={revisarAprobacion}>
              Aprobar conteo
            </Boton>
          </div>
        </Card>
      )}

      {(c.estado === 'APROBADO' || c.justificacion) && (
        <Card icono={<FileText size={20} strokeWidth={1.75} />} titulo="Aprobación">
          <dl className="grid gap-x-8 gap-y-3 text-[13px] sm:grid-cols-3">
            <div>
              <dt className="text-[11px] uppercase tracking-wider text-nh-muted">Terminó el conteo</dt>
              <dd className="text-nh-strong">{c.terminadoPor?.nombre ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase tracking-wider text-nh-muted">Aprobó</dt>
              <dd className="text-nh-strong">{c.aprobadoPor?.nombre ?? '—'}</dd>
              {c.aprobadoEn && <dd className="font-mono text-[12px] text-nh-muted">{formatoFechaHora(c.aprobadoEn)}</dd>}
            </div>
            <div>
              <dt className="text-[11px] uppercase tracking-wider text-nh-muted">Ajustes generados</dt>
              <dd className="flex flex-wrap gap-2">
                {c.ajustes.length === 0 && <span className="text-nh-muted">Ninguno: sin diferencias</span>}
                {c.ajustes.map((a) => (
                  <Link key={a.id} href={`/inventario/ajustes/${a.id}`} className="font-mono text-nh-primary-bright hover:underline">
                    {a.numero} <span className="font-sans text-[11px] text-nh-muted">({NOMBRES_MOTIVO_DIFERENCIA[a.motivo]})</span>
                  </Link>
                ))}
              </dd>
            </div>
            {c.justificacion && <p className="text-nh-text sm:col-span-3">“{c.justificacion}”</p>}
          </dl>
        </Card>
      )}

      {aprobar && (
        <DialogoConfirmacion titulo={`Aprobar ${c.numero}`} textoConfirmar="Aprobar y ajustar" onConfirmar={ejecutarAprobacion} onCancelar={() => setAprobar(false)}>
          <p>
            {conDiferencia.length
              ? `Se generan ${ajustesPrevistos} ajuste${ajustesPrevistos === 1 ? '' : 's'} (uno por motivo) que mueven el Kardex de ${conDiferencia.length} producto${conDiferencia.length === 1 ? '' : 's'}.`
              : 'El conteo se cierra sin ajustes.'}
          </p>
          {conCostos && conDiferencia.length > 0 && (
            <p className="mt-2">
              Neto valorizado: <strong className="font-mono text-nh-strong">{formatoPesos(c.valorNeto ?? '0')}</strong>
            </p>
          )}
        </DialogoConfirmacion>
      )}
      {anular && (
        <DialogoConfirmacion
          titulo={`Anular ${c.numero}`}
          textoConfirmar="Anular conteo"
          peligroso
          onConfirmar={ejecutarAnulacion}
          onCancelar={() => {
            setAnular(false);
            setErrorAnulacion(undefined);
          }}
        >
          <p>Lo contado se descarta y el inventario no cambia. Los productos quedan libres para otro conteo.</p>
          <AreaTexto
            etiqueta="Motivo"
            rows={3}
            maxLength={280}
            autoFocus
            value={motivoAnulacion}
            error={errorAnulacion}
            onChange={(e) => {
              setMotivoAnulacion(e.target.value);
              setErrorAnulacion(undefined);
            }}
          />
        </DialogoConfirmacion>
      )}
    </div>
  );
}