'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowLeftRight, Banknote, CheckCircle2, LockOpen, MonitorSmartphone, ReceiptText, ScanBarcode, Wallet } from 'lucide-react';
import { PanelConfirmaciones } from './PanelConfirmaciones';
import { EstadoCaja } from '@nohemi/contracts';
import { Alerta, Badge, Boton, Card, KpiRow } from '@nohemi/ui';
import { Cargando } from '@/components/comun/Cargando';
import { Migas } from '@/components/comun/Migas';
import { useRecurso } from '@/hooks/useRecurso';
import { formatoPesos } from '@/lib/formato';
import { formatoFechaHora } from '@/lib/inventario';
import { useSesion } from '@/lib/sesion/SesionProvider';
import { DialogoAperturaTurno } from './DialogoAperturaTurno';

const PENDIENTES = [
  { titulo: 'Sangrías y avances', descripcion: 'Retiros parciales de efectivo con tope por terminal (RF-19).', icono: ArrowLeftRight, hito: 'Hito 4' },
  { titulo: 'Arqueo ciego y cierre', descripcion: 'Conteo por denominación sin ver el saldo teórico (RF-20).', icono: Banknote, hito: 'Hito 4' },
] as const;

/** RF-18 · La caja de esta terminal: turno vigente o apertura con base entregada por un supervisor. */
export function PanelCaja() {
  const { tienePermiso } = useSesion();
  const caja = useRecurso('/caja/turno', EstadoCaja);
  const [abriendo, setAbriendo] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  const c = caja.datos;
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Caja y Tesorería' }]} />
      <header className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold text-nh-strong">Módulo 4 · Caja y Tesorería</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">Turno de caja por terminal: sin turno abierto no se factura ni se reciben pagos (RF-18).</p>
        </div>
        {c?.puedeAbrir && (
          <Boton icono={<LockOpen size={15} />} onClick={() => setAbriendo(true)}>
            Abrir turno
          </Boton>
        )}
        {c?.esPropio && c.turno?.estado === 'ABIERTO' && tienePermiso('facturacion:crear') && (
          <Link href="/caja/pos" className="inline-flex">
            <Boton icono={<ScanBarcode size={15} />} tabIndex={-1}>
              Ir al punto de venta
            </Boton>
          </Link>
        )}
      </header>

      {caja.error && <Alerta tono="peligro" icono={<AlertTriangle size={15} />}>{caja.error}</Alerta>}
      {!c && !caja.error && <Cargando mensaje="Consultando la caja…" />}
      {aviso && (
        <Alerta tono="exito" icono={<CheckCircle2 size={15} />}>
          {aviso}
        </Alerta>
      )}

      {c && (
        <div className="grid gap-5 lg:grid-cols-3">
          <Card icono={<MonitorSmartphone size={20} strokeWidth={1.75} />} titulo="Terminal de esta sesión">
            {c.terminal ? (
              <dl className="space-y-1 text-[12px]">
                <div className="flex items-center gap-2">
                  <dt className="sr-only">Código</dt>
                  <dd className="font-mono text-lg font-semibold text-nh-strong">{c.terminal.codigo}</dd>
                  <Badge tono={c.terminal.tipo === 'POS' ? 'primario' : 'neutro'}>{c.terminal.tipo}</Badge>
                </div>
                <div>
                  <dt className="sr-only">Nombre y sede</dt>
                  <dd className="text-nh-text">
                    {c.terminal.nombre} · {c.terminal.sucursal.nombre}
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="text-[12px] text-nh-muted">Sesión sin terminal. Para operar una caja, inicie sesión escribiendo el código de la terminal POS.</p>
            )}
          </Card>

          <Card icono={<Wallet size={20} strokeWidth={1.75} />} titulo="Turno" className="lg:col-span-2">
            {c.turno ? (
              <div className="space-y-3">
                <p className="flex flex-wrap items-center gap-2 text-[13px] text-nh-text">
                  <Badge tono={c.turno.estado === 'ABIERTO' ? 'exito' : 'alerta'}>{c.turno.estado === 'ABIERTO' ? 'Abierto' : 'En arqueo'}</Badge>
                  {c.esPropio ? 'Su turno: puede facturar en esta caja.' : `Turno de ${c.turno.cajero.nombre}: solo esa persona factura en esta caja.`}
                </p>
                <KpiRow
                  items={[
                    { etiqueta: 'Cajero', valor: c.turno.cajero.nombre },
                    { etiqueta: 'Base inicial', valor: formatoPesos(c.turno.baseInicial) },
                    { etiqueta: 'Entregó la base', valor: c.turno.baseEntregadaPor.nombre },
                    { etiqueta: 'Abierto', valor: formatoFechaHora(c.turno.abiertoEn) },
                  ]}
                />
                {c.turno.observaciones && <p className="text-[12px] text-nh-muted">Observaciones: {c.turno.observaciones}</p>}
              </div>
            ) : (
              <div className="space-y-3 text-[13px]">
                <p className="text-nh-text">No hay turno abierto en esta caja.</p>
                {c.motivo && <Alerta tono={c.turnoEnOtraTerminal ? 'alerta' : 'info'}>{c.motivo}</Alerta>}
                {c.turnoEnOtraTerminal && (
                  <p className="text-[12px] text-nh-muted">
                    Su turno en {c.turnoEnOtraTerminal.terminal} sigue abierto desde {formatoFechaHora(c.turnoEnOtraTerminal.abiertoEn)}: ciérrelo con arqueo antes de cambiar de caja.
                  </p>
                )}
                {c.puedeAbrir && (
                  <Boton icono={<LockOpen size={15} />} onClick={() => setAbriendo(true)}>
                    Abrir turno con base de {formatoPesos(c.baseSugerida)}
                  </Boton>
                )}
              </div>
            )}
          </Card>
        </div>
      )}

      {(tienePermiso('facturacion:leer') || tienePermiso('cotizaciones:leer')) && (
        <Link href="/ventas/preventas" className="group block rounded-md hover:[&>section]:border-nh-primary/60">
          <Card icono={<ReceiptText size={20} strokeWidth={1.75} />} titulo="Preventas que esperan cobro" descripcion="Tickets de los vendedores de la sede; escanee el código para abrir el pedido." />
        </Link>
      )}
      {tienePermiso('caja:aprobar') && <PanelConfirmaciones />}

      <section aria-labelledby="titulo-pendientes-caja">
        <h2 id="titulo-pendientes-caja" className="mb-3 text-sm font-semibold text-nh-strong">
          Próximas pantallas del módulo
        </h2>
        <ul className="grid gap-3 md:grid-cols-3">
          {PENDIENTES.map((p) => (
            <li key={p.titulo}>
              <Card icono={<p.icono size={20} strokeWidth={1.75} />} titulo={p.titulo} descripcion={p.descripcion} extra={<Badge tono="alerta">{p.hito}</Badge>} className="h-full" />
            </li>
          ))}
        </ul>
      </section>

      {abriendo && c && (
        <DialogoAperturaTurno
          caja={c}
          onCerrar={() => setAbriendo(false)}
          onAbierto={(t) => {
            setAbriendo(false);
            setAviso(`Turno abierto con base de ${formatoPesos(t.baseInicial)} entregada por ${t.baseEntregadaPor.nombre}.`);
            void caja.recargar();
          }}
        />
      )}
    </div>
  );
}