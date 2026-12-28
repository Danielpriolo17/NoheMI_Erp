'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Calculator, CheckCircle2, FileClock, FilePlus2, Lock, LockOpen, Users } from 'lucide-react';
import { ClienteDetalle, type CuentaAbierta, NOMBRES_SEGMENTO } from '@nohemi/contracts';
import { Alerta, Badge, Boton, Card, cn } from '@nohemi/ui';
import { Cargando } from '@/components/comun/Cargando';
import { Migas } from '@/components/comun/Migas';
import { useRecurso } from '@/hooks/useRecurso';
import { fechaCorta, formatoPesos } from '@/lib/formato';
import { useSesion } from '@/lib/sesion/SesionProvider';
import { formatoFechaHora } from '@/lib/inventario';
import { TONO_SEGMENTO } from '@/lib/precios';
import { AutorizadosCliente } from './AutorizadosCliente';
import { CondicionesCliente } from './CondicionesCliente';
import { DialogoBloqueo } from './DialogoBloqueo';
import { InsigniaCredito, TarjetaCredito } from './EstadoCreditoCliente';
import { FormCliente } from './FormCliente';
import { ObrasCliente } from './ObrasCliente';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const th = 'px-2 py-2 font-medium first:pl-4 last:pr-4';
const td = 'px-2 py-2 align-middle first:pl-4 last:pr-4';

/** Facturas a crédito con saldo (RF-23): solo para quien consulta la cartera. */
function CarteraPendiente({ cuentas }: { cuentas: readonly CuentaAbierta[] }) {
  return (
    <Card icono={<FileClock size={20} strokeWidth={1.75} />} titulo="Facturas pendientes" descripcion="Cartera a crédito con saldo; los abonos se registran en Caja y Tesorería.">
      {cuentas.length === 0 ? (
        <p className="py-6 text-center text-[13px] text-nh-muted">El cliente está al día: no tiene facturas pendientes.</p>
      ) : (
        <div className="-mx-4 overflow-x-auto">
          <table className="w-full min-w-640px text-left text-[12px] tabular-nums">
            <thead className="border-y border-nh-border bg-nh-canvas/60 text-[11px] uppercase tracking-wider text-nh-muted">
              <tr>
                <th scope="col" className={th}>Factura</th>
                <th scope="col" className={th}>Emitida</th>
                <th scope="col" className={th}>Vence</th>
                <th scope="col" className={cn(th, 'text-right')}>Valor</th>
                <th scope="col" className={cn(th, 'text-right')}>Saldo</th>
                <th scope="col" className={cn(th, 'text-right')}>Mora</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-nh-border">
              {cuentas.map((c) => (
                <tr key={c.id} className="text-nh-text">
                  <td className={cn(td, 'font-mono font-semibold text-nh-strong')}>{c.factura}</td>
                  <td className={td}>{formatoFechaHora(c.fechaEmision).slice(0, 10)}</td>
                  <td className={td}>{fechaCorta(c.fechaVencimiento)}</td>
                  <td className={cn(td, 'text-right font-mono')}>{formatoPesos(c.valorOriginal)}</td>
                  <td className={cn(td, 'text-right font-mono font-semibold text-nh-strong')}>{formatoPesos(c.saldo)}</td>
                  <td className={cn(td, 'text-right')}>
                    {c.diasMora > 0 ? <Badge tono="peligro">{c.diasMora} días</Badge> : <span className="text-[11px] text-nh-muted">{c.diasMora === 0 ? 'Vence hoy' : `En ${-c.diasMora} días`}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

/** RF-12 · Ficha del cliente: cupo y cartera, condiciones, datos, obras y personas autorizadas. */
export function FichaCliente({ id, recienCreado }: { id: string; recienCreado: boolean }) {
  const cliente = useRecurso(UUID.test(id) ? `/ventas/clientes/${id}` : null, ClienteDetalle);
  const { tienePermiso } = useSesion();
  const [bloqueo, setBloqueo] = useState<'bloquear' | 'desbloquear' | null>(null);

  useEffect(() => {
    if (recienCreado) window.history.replaceState(null, '', window.location.pathname);
  }, [recienCreado]);

  if (!UUID.test(id) || (cliente.error && !cliente.datos)) {
    return (
      <div className="mx-auto max-w-xl pt-10">
        <Card icono={<Users size={20} strokeWidth={1.75} />} titulo="Cliente no encontrado" descripcion={cliente.error ?? 'La dirección no corresponde a un cliente.'} />
      </div>
    );
  }
  const c = cliente.datos;
  if (!c) return <Cargando mensaje="Cargando cliente…" />;
  const recargar = () => void cliente.recargar();

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Ventas y POS', href: '/ventas' }, { titulo: 'Clientes', href: '/ventas/clientes' }, { titulo: c.razonSocial }]} />
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold text-nh-strong">
            {c.razonSocial}
            <Badge tono={TONO_SEGMENTO[c.segmento]}>{NOMBRES_SEGMENTO[c.segmento]}</Badge>
            <InsigniaCredito estado={c.estadoCredito} />
          </h1>
          <p className="mt-0.5 font-mono text-[13px] text-nh-muted">
            {c.tipoIdentificacion === 'NIT' ? 'NIT ' : `${c.tipoIdentificacion} `}
            {c.identificacion}
            <span className="font-sans">
              {' '}
              · lista {c.lista.nombre} · creado por {c.creadoPor} el {formatoFechaHora(c.creadoEn)}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {tienePermiso('cotizaciones:crear') && c.estado === 'ACTIVO' && (
            <Link href={`/ventas/cotizaciones/nueva?cliente=${c.id}`} className="inline-flex">
              <Boton variante="secundario" icono={<FilePlus2 size={15} />} tabIndex={-1}>
                Nueva cotización
              </Boton>
            </Link>
          )}
          <Link href={`/ventas/precios?cliente=${c.id}`} className="inline-flex">
            <Boton variante="secundario" icono={<Calculator size={15} />} tabIndex={-1}>
              Consultar precios
            </Boton>
          </Link>
          {c.bloqueo && c.permisos.desbloquear && (
            <Boton variante="secundario" icono={<LockOpen size={15} />} onClick={() => setBloqueo('desbloquear')}>
              Restablecer crédito
            </Boton>
          )}
          {!c.bloqueo && c.permisos.bloquear && c.estado === 'ACTIVO' && (
            <Boton variante="secundario" icono={<Lock size={15} />} onClick={() => setBloqueo('bloquear')}>
              Suspender crédito
            </Boton>
          )}
        </div>
      </header>

      {recienCreado && (
        <Alerta tono="exito" icono={<CheckCircle2 size={15} />}>
          Cliente creado. Agregue sus obras y las personas autorizadas para retirar material.
        </Alerta>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <TarjetaCredito credito={c.credito} decidido={c.bloqueo ? `Suspendido por ${c.bloqueo.por} el ${formatoFechaHora(c.bloqueo.en)}` : null} />
        <CondicionesCliente key={c.id} cliente={c} onGuardado={recargar} />
      </div>

      {c.cartera && <CarteraPendiente cuentas={c.cartera} />}

      <FormCliente key={c.id} cliente={c} soloLectura={!c.permisos.editarFicha} onGuardado={recargar} />

      <div className="grid gap-5 lg:grid-cols-2">
        <ObrasCliente cliente={c} onCambio={recargar} />
        <AutorizadosCliente cliente={c} onCambio={recargar} />
      </div>

      {bloqueo && (
        <DialogoBloqueo
          clienteId={c.id}
          razonSocial={c.razonSocial}
          accion={bloqueo}
          onCerrar={() => setBloqueo(null)}
          onHecho={() => {
            setBloqueo(null);
            recargar();
          }}
        />
      )}
    </div>
  );
}