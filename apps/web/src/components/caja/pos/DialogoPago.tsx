'use client';

import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Banknote, CheckCircle2, CreditCard, KeyRound, Landmark, Plus, Trash2, Wallet } from 'lucide-react';
import {
  type DatosCobro, FacturaEmitida, type MedioPago, type PagoEntrada, type Previsualizacion, contextoDescuentosVenta, contextoLiberarCupo,
} from '@nohemi/contracts';
import { Alerta, Boton, Dialogo, IconButton, Kbd, cn } from '@nohemi/ui';
import { ErrorApi, api } from '@/lib/api';
import { comboDesdeEvento, etiquetaCombo } from '@/lib/atajos';
import { useAutorizacionSupervisor } from '@/lib/autorizacion/AutorizacionProvider';
import { formatoPesos, normalizarMonto } from '@/lib/formato';
import { erroresDeApi } from '@/lib/formularios';
import { ETIQUETA_MEDIO, MEDIOS_POS, aPesos } from '@/lib/pos';

const entrada = 'h-9 w-full rounded border border-nh-border bg-nh-canvas px-2 text-[13px] text-nh-strong outline-none focus:border-nh-primary-bright';
const etiqueta = 'mb-1 block text-[11px] uppercase tracking-wider text-nh-muted';
const CONFIRMAR = 'f9';

interface Fila {
  clave: string;
  medio: MedioPago;
  /** Valor del pago; en efectivo se calcula con lo recibido. */
  valor: string;
  recibido: string;
  numeroAprobacion: string;
  banco: string;
  referencia: string;
  saldoFavorId: string;
}

/** Datos de la venta que el diálogo completa con los pagos. */
export type VentaParaCobrar = Omit<DatosCobro, 'operacionId' | 'pagos' | 'aprobacionDescuentoId' | 'aprobacionCreditoId'>;

const num = (texto: string) => {
  const n = Number(normalizarMonto(texto || '0'));
  return Number.isFinite(n) ? n : Number.NaN;
};

/**
 * RF-18 · Pagos mixtos: efectivo (con vueltos), tarjetas con voucher, transferencia y cheque con
 * banco y referencia única, crédito del cliente y saldo a favor. Solo confirma cuando lo pagado
 * cuadra al peso. Pide al supervisor lo que haga falta (descuento o cupo) sin perder lo digitado;
 * reintentar usa la misma operación, así que nunca factura dos veces.
 */
export function DialogoPago({ previa, venta, onCerrar, onCobrado }: { previa: Previsualizacion; venta: VentaParaCobrar; onCerrar: () => void; onCobrado: (f: FacturaEmitida) => void }) {
  const solicitarAutorizacion = useAutorizacionSupervisor();
  const operacionId = useRef(crypto.randomUUID());
  const total = Number(previa.total);
  const [filas, setFilas] = useState<Fila[]>([{ clave: 'ef', medio: 'EFECTIVO', valor: '', recibido: '', numeroAprobacion: '', banco: '', referencia: '', saldoFavorId: '' }]);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const aprobaciones = useRef<{ descuento: string | null; credito: string | null }>({ descuento: null, credito: null });
  const contenedor = useRef<HTMLDivElement>(null);
  const cantidadFilas = useRef(filas.length);

  // Al agregar un medio se enfoca su primer campo; al quitarlo, el foco no se sale del diálogo
  useEffect(() => {
    const antes = cantidadFilas.current;
    cantidadFilas.current = filas.length;
    if (filas.length === antes) return;
    const destino =
      filas.length > antes
        ? contenedor.current?.querySelector<HTMLElement>('li:last-of-type [data-foco]')
        : contenedor.current?.querySelector<HTMLElement>('[data-agregar]');
    destino?.focus();
  }, [filas.length]);

  const calculo = useMemo(() => {
    const otros = filas.filter((f) => f.medio !== 'EFECTIVO').reduce((s, f) => s + (num(f.valor) || 0), 0);
    const ef = filas.find((f) => f.medio === 'EFECTIVO');
    const recibido = ef ? num(ef.recibido) || 0 : 0;
    const valorEfectivo = Math.min(recibido, Math.max(total - otros, 0));
    const pagado = otros + valorEfectivo;
    return { otros, recibido, valorEfectivo, cambio: Math.max(recibido - valorEfectivo, 0), faltante: Math.round((total - pagado) * 100) / 100, excede: Math.round((otros - total) * 100) / 100 };
  }, [filas, total]);

  const cambiar = (clave: string, c: Partial<Fila>) => setFilas((fs) => fs.map((f) => (f.clave === clave ? { ...f, ...c } : f)));
  const agregar = (medio: MedioPago) => {
    if (medio === 'EFECTIVO' && filas.some((f) => f.medio === 'EFECTIVO')) return;
    if (medio === 'CREDITO_INTERNO' && filas.some((f) => f.medio === 'CREDITO_INTERNO')) return;
    const restante = Math.max(calculo.faltante, 0);
    const saldo = medio === 'SALDO_FAVOR' ? previa.saldosFavor.find((s) => !filas.some((f) => f.saldoFavorId === s.id)) : undefined;
    const valor = saldo ? Math.min(restante, Number(saldo.saldo)) : restante;
    setFilas((fs) => [
      ...fs,
      {
        clave: `${medio}-${Date.now()}`,
        medio,
        valor: medio === 'EFECTIVO' ? '' : aPesos(valor),
        recibido: medio === 'EFECTIVO' ? aPesos(restante) : '',
        numeroAprobacion: '',
        banco: '',
        referencia: '',
        saldoFavorId: saldo?.id ?? '',
      },
    ]);
  };

  const disponibles = MEDIOS_POS.filter((m) => {
    if (m.medio === 'EFECTIVO' || m.medio === 'CREDITO_INTERNO') return !filas.some((f) => f.medio === m.medio) && (m.medio !== 'CREDITO_INTERNO' || !previa.cliente.consumidorFinal);
    if (m.medio === 'SALDO_FAVOR') return previa.saldosFavor.some((s) => !filas.some((f) => f.saldoFavorId === s.id));
    return true;
  });

  const pagos = (): PagoEntrada[] =>
    filas.flatMap((f): PagoEntrada[] => {
      switch (f.medio) {
        case 'EFECTIVO':
          return calculo.valorEfectivo > 0 ? [{ medio: 'EFECTIVO', valor: aPesos(calculo.valorEfectivo), recibido: aPesos(calculo.recibido) }] : [];
        case 'TARJETA_DEBITO':
        case 'TARJETA_CREDITO':
          return [{ medio: f.medio, valor: normalizarMonto(f.valor), numeroAprobacion: f.numeroAprobacion }];
        case 'TRANSFERENCIA':
        case 'CHEQUE':
          return [{ medio: f.medio, valor: normalizarMonto(f.valor), banco: f.banco, referencia: f.referencia }];
        case 'CREDITO_INTERNO':
          return [{ medio: 'CREDITO_INTERNO', valor: normalizarMonto(f.valor) }];
        case 'SALDO_FAVOR':
          return [{ medio: 'SALDO_FAVOR', valor: normalizarMonto(f.valor), saldoFavorId: f.saldoFavorId }];
      }
    });

  const credito = () => filas.filter((f) => f.medio === 'CREDITO_INTERNO').reduce((s, f) => s + (num(f.valor) || 0), 0);
  const clienteId = previa.cliente.consumidorFinal ? null : previa.cliente.id;

  const confirmar = async () => {
    if (enviando || calculo.faltante !== 0 || calculo.excede > 0) return;
    setError(null);
    setEnviando(true);
    if (previa.requiereAutorizacionDescuento && !aprobaciones.current.descuento) {
      const a = await solicitarAutorizacion({
        accion: 'venta:descuento_extra',
        contexto: contextoDescuentosVenta(clienteId, (venta.lineas ?? []).map((l) => ({ productoUnidadId: l.productoUnidadId, descuentoManualPct: l.descuentoManualPct ?? '0' }))),
        motivo: 'Descuento especial en caja',
        resumen: `${previa.cliente.razonSocial} · ${formatoPesos(previa.total)}`,
      });
      if (!a) return setEnviando(false);
      aprobaciones.current.descuento = a.id;
    }
    for (let intento = 0; intento < 2; intento++) {
      try {
        const f = await api('/caja/cobros', {
          metodo: 'POST',
          cuerpo: { ...venta, operacionId: operacionId.current, pagos: pagos(), aprobacionDescuentoId: aprobaciones.current.descuento, aprobacionCreditoId: aprobaciones.current.credito },
          esquema: FacturaEmitida,
        });
        onCobrado(f);
        return;
      } catch (e) {
        if (e instanceof ErrorApi && e.codigo === 'REQUIERE_APROBACION' && e.detalle?.accion === 'cliente:liberar_cupo' && clienteId && intento === 0) {
          const a = await solicitarAutorizacion({
            accion: 'cliente:liberar_cupo',
            recursoTipo: 'cliente',
            recursoId: clienteId,
            contexto: contextoLiberarCupo(clienteId, aPesos(credito())),
            motivo: e.message,
            resumen: `${previa.cliente.razonSocial} · crédito ${formatoPesos(credito())}`,
          });
          if (!a) break;
          aprobaciones.current.credito = a.id;
          continue;
        }
        setError(erroresDeApi(e).general ?? 'No fue posible registrar el cobro');
        break;
      }
    }
    setEnviando(false);
  };
  // El diálogo no deja pasar las teclas a los atajos globales: estos se atienden aquí
  const atajos: Record<string, () => void> = {
    [CONFIRMAR]: () => void confirmar(),
    'ctrl+enter': () => void confirmar(),
    ...Object.fromEntries(MEDIOS_POS.filter((m) => m.atajo).map((m) => [m.atajo as string, () => agregar(m.medio)])),
  };
  const onTecla = (e: KeyboardEvent) => {
    const accion = atajos[comboDesdeEvento(e.nativeEvent)];
    if (!accion) return;
    e.preventDefault();
    accion();
  };

  const cuadra = calculo.faltante === 0 && calculo.excede <= 0;
  return (
    <Dialogo
      icono={<Wallet size={18} />}
      titulo={`Cobrar ${formatoPesos(previa.total)}`}
      descripcion={`${previa.cliente.razonSocial} · ${venta.tipoDocumento === 'POS' ? 'POS electrónico' : 'Factura electrónica'}`}
      onCerrar={onCerrar}
      bloqueado={enviando}
      className="sm:max-w-2xl"
      pie={
        <>
          <Boton variante="secundario" onClick={onCerrar} disabled={enviando}>
            Volver
          </Boton>
          <Boton icono={<CheckCircle2 size={15} />} onClick={() => void confirmar()} cargando={enviando} disabled={!cuadra}>
            Confirmar cobro
            <Kbd className="ml-1 border-white/30 bg-white/10 text-white">{etiquetaCombo(CONFIRMAR)}</Kbd>
          </Boton>
        </>
      }
    >
      <div ref={contenedor} className="space-y-4" onKeyDown={onTecla}>
        {error && <Alerta tono="peligro">{error}</Alerta>}
        {previa.requiereAutorizacionDescuento && (
          <Alerta tono="alerta" icono={<KeyRound size={15} />}>
            Hay descuentos por encima del libre: al confirmar, un supervisor debe autorizarlos.
          </Alerta>
        )}

        <ul className="space-y-3">
          {filas.map((f) => (
            <li key={f.clave} className="rounded-md border border-nh-border bg-nh-canvas/40 p-3">
              <div className="mb-2 flex items-center gap-2">
                {f.medio === 'EFECTIVO' ? <Banknote size={16} className="text-nh-success" aria-hidden /> : f.medio.startsWith('TARJETA') ? <CreditCard size={16} aria-hidden /> : <Landmark size={16} aria-hidden />}
                <span className="text-[13px] font-semibold text-nh-strong">{ETIQUETA_MEDIO[f.medio]}</span>
                {f.medio === 'TRANSFERENCIA' || f.medio === 'CHEQUE' ? <span className="text-[11px] text-nh-warning">Tesorería lo confirma</span> : null}
                <IconButton etiqueta={`Quitar ${ETIQUETA_MEDIO[f.medio]}`} onClick={() => setFilas((fs) => fs.filter((x) => x.clave !== f.clave))} className="ml-auto size-7 text-nh-muted hover:bg-white/5 hover:text-nh-danger">
                  <Trash2 size={14} />
                </IconButton>
              </div>
              {f.medio === 'EFECTIVO' ? (
                <div className="grid gap-3 sm:grid-cols-3">
                  <label className="block">
                    <span className={etiqueta}>Recibido</span>
                    <input data-autofocus data-foco inputMode="decimal" value={f.recibido} onFocus={(e) => e.target.select()} onChange={(e) => cambiar(f.clave, { recibido: e.target.value })} className={cn(entrada, 'font-mono text-lg')} />
                  </label>
                  <div>
                    <span className={etiqueta}>Aplica</span>
                    <p className="font-mono text-lg text-nh-strong tabular-nums">{formatoPesos(calculo.valorEfectivo)}</p>
                  </div>
                  <div>
                    <span className={etiqueta}>Vueltos</span>
                    <p className={cn('font-mono text-2xl font-bold tabular-nums', calculo.cambio > 0 ? 'text-nh-success' : 'text-nh-muted')}>{formatoPesos(calculo.cambio)}</p>
                  </div>
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-3">
                  <label className="block">
                    <span className={etiqueta}>Valor</span>
                    <input data-foco inputMode="decimal" value={f.valor} onFocus={(e) => e.target.select()} onChange={(e) => cambiar(f.clave, { valor: e.target.value })} className={cn(entrada, 'font-mono')} />
                  </label>
                  {(f.medio === 'TARJETA_DEBITO' || f.medio === 'TARJETA_CREDITO') && (
                    <label className="block">
                      <span className={etiqueta}>N.º de aprobación del voucher</span>
                      <input data-autofocus value={f.numeroAprobacion} onChange={(e) => cambiar(f.clave, { numeroAprobacion: e.target.value })} className={cn(entrada, 'font-mono')} />
                    </label>
                  )}
                  {(f.medio === 'TRANSFERENCIA' || f.medio === 'CHEQUE') && (
                    <>
                      <label className="block">
                        <span className={etiqueta}>Banco</span>
                        <input data-autofocus value={f.banco} placeholder="Bancolombia, Nequi…" onChange={(e) => cambiar(f.clave, { banco: e.target.value })} className={entrada} />
                      </label>
                      <label className="block">
                        <span className={etiqueta}>{f.medio === 'CHEQUE' ? 'N.º de cheque' : 'Referencia'}</span>
                        <input value={f.referencia} onChange={(e) => cambiar(f.clave, { referencia: e.target.value })} className={cn(entrada, 'font-mono uppercase')} />
                      </label>
                    </>
                  )}
                  {f.medio === 'CREDITO_INTERNO' && previa.credito && (
                    <p className="text-[12px] text-nh-muted sm:col-span-2">
                      Cupo disponible {formatoPesos(previa.credito.disponible)} · plazo {previa.credito.plazoDias} días
                      {previa.credito.motivo && <span className="block text-nh-warning">{previa.credito.motivo}: se pedirá autorización.</span>}
                    </p>
                  )}
                  {f.medio === 'SALDO_FAVOR' && (
                    <label className="block sm:col-span-2">
                      <span className={etiqueta}>Saldo</span>
                      <select value={f.saldoFavorId} onChange={(e) => cambiar(f.clave, { saldoFavorId: e.target.value })} className={entrada}>
                        {previa.saldosFavor.map((s) => (
                          <option key={s.id} value={s.id}>
                            {formatoPesos(s.saldo)} · {s.origen.replaceAll('_', ' ').toLowerCase()}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>

        <div className="flex flex-wrap gap-2">
          {disponibles.map((m) => (
            <Boton key={m.medio} data-agregar variante="secundario" icono={<Plus size={14} />} onClick={() => agregar(m.medio)}>
              {m.etiqueta}
              {m.atajo && <Kbd className="ml-1">{etiquetaCombo(m.atajo)}</Kbd>}
            </Boton>
          ))}
        </div>

        <div className={cn('flex items-center justify-between rounded-md border px-4 py-3', cuadra ? 'border-nh-success/50 bg-nh-success/10' : 'border-nh-border bg-nh-surface')} role="status">
          <span className="text-[13px] text-nh-text">{cuadra ? 'Pago completo' : calculo.excede > 0 ? 'Los pagos superan el total' : 'Falta por pagar'}</span>
          <span className={cn('font-mono text-xl font-bold tabular-nums', cuadra ? 'text-nh-success' : 'text-nh-strong')}>
            {formatoPesos(cuadra ? total : calculo.excede > 0 ? calculo.excede : calculo.faltante)}
          </span>
        </div>
      </div>
    </Dialogo>
  );
}