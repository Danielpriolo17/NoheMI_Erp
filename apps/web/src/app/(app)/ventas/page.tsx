'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { Boxes, ChevronRight, ClipboardList, FileText, PackageCheck, Receipt, ReceiptText, ScanLine, Tags, Truck, Undo2, Users, Calculator } from 'lucide-react';
import { Badge, Card } from '@nohemi/ui';
import { Migas } from '@/components/comun/Migas';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { useSesion } from '@/lib/sesion/SesionProvider';

const PENDIENTES = [
  { titulo: 'Prueba de entrega y fletes', descripcion: 'Firma y foto de entrega desde el celular del conductor, cierre de ruta y liquidación de fletes (RF-16).', icono: Truck, hito: 'Hito 3.5-B' },
  { titulo: 'Devoluciones y notas crédito', descripcion: 'Inspección física, reingreso a Kardex y nota crédito (RF-17).', icono: Undo2, hito: 'Hito 3.6' },
] as const;

function Acceso({ href, icono, titulo, descripcion }: { href: string; icono: ReactNode; titulo: string; descripcion: string }) {
  return (
    <Link href={href} className="group block h-full rounded-md [&>section]:h-full [&>section]:transition-colors hover:[&>section]:border-nh-primary/60">
      <Card
        icono={icono}
        titulo={titulo}
        descripcion={descripcion}
        extra={<ChevronRight size={16} className="shrink-0 text-nh-muted transition-transform group-hover:translate-x-0.5" aria-hidden />}
      />
    </Link>
  );
}

export default function PaginaVentas() {
  const { tienePermiso } = useSesion();
  const consulta = tienePermiso('cotizaciones:leer') || tienePermiso('facturacion:leer') || tienePermiso('costos:leer');
  return (
    <ProtegerModulo slug="ventas">
      <div className="mx-auto max-w-6xl space-y-6">
        <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Ventas y POS' }]} />
        <header>
          <h1 className="text-xl font-semibold text-nh-strong">Módulo 3 · Ventas y POS</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">Precios por segmento, clientes y cupos, cotizaciones, facturación en caja, custodia, despachos y devoluciones.</p>
        </header>
        <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {tienePermiso('facturacion:crear') && (
            <li>
              <Acceso
                href="/caja/pos"
                icono={<Receipt size={20} strokeWidth={1.75} />}
                titulo="Punto de venta"
                descripcion="Cobro del ticket o venta directa con pagos mixtos, factura electrónica o POS, tirilla y alistamiento (RF-14, RF-18)."
              />
            </li>
          )}
            {tienePermiso('cotizaciones:leer') && (
            <li>
              <Acceso
                href="/ventas/cotizaciones"
                icono={<FileText size={20} strokeWidth={1.75} />}
                titulo="Cotizaciones"
                descripcion="Cotización formal numerada con vigencia, reserva temporal, envío al cliente y conversión a preventa (RF-13)."
               />
            </li>
          )}
          {(tienePermiso('cotizaciones:leer') || tienePermiso('facturacion:leer')) && (
            <li>
              <Acceso
                href="/ventas/preventas"
                icono={<ReceiptText size={20} strokeWidth={1.75} />}
                titulo="Preventas de mostrador"
                descripcion="El vendedor arma el pedido y entrega un ticket con código de barras que la caja escanea y cobra (RF-14)."
              />
            </li>
          )}
          {tienePermiso('despachos:editar') && (tienePermiso('recepcion:crear') || tienePermiso('traslados:crear')) && (
            <li>
              <Acceso
                href="/ventas/alistamiento"
                icono={<Boxes size={20} strokeWidth={1.75} />}
                titulo="Alistamiento en bodega"
                descripcion="Órdenes que generan el cobro y los vales: tomar, alistar y reportar faltantes, que se bloquean y se cuentan (RF-15, CB-02)."
              />
            </li>
          )}
          {tienePermiso('despachos:crear') && (
            <li>
              <Acceso
                href="/ventas/despachos"
                icono={<Truck size={20} strokeWidth={1.75} />}
                titulo="Despachos y rutas"
                descripcion="Domicilios alistados por zona, planilla con vehículo y conductor según su capacidad, cargue y manifiesto con QR (RF-16)."
              />
            </li>
          )}
          {tienePermiso('porteria:validar_salida') && (
            <li>
              <Acceso
                href="/ventas/porteria"
                icono={<ScanLine size={20} strokeWidth={1.75} />}
                titulo="Portería"
                descripcion="Escanee el QR del comprobante, compare lo que sale y autorice una única vez (CB-07)."
              />
            </li>
          )}
          {tienePermiso('despachos:leer') && (tienePermiso('facturacion:leer') || tienePermiso('despachos:crear') || tienePermiso('recepcion:crear')) && (
            <li>
              <Acceso
                href="/ventas/custodia"
                icono={<PackageCheck size={20} strokeWidth={1.75} />}
                titulo="Material en custodia"
                descripcion="Lo facturado sin retirar por cliente, vales de retiro parcial con firma, antigüedad y conciliación (RF-15)."
              />
            </li>
          )}
          {tienePermiso('cotizaciones:leer') && (
            <li>
              <Acceso
                href="/ventas/clientes"
                icono={<Users size={20} strokeWidth={1.75} />}
                titulo="Clientes y cupos de crédito"
                descripcion="NIT verificado, segmento y lista asignada, cupo, plazo y mora, obras y personas autorizadas (RF-12)."
              />
            </li>
          )}
          {consulta && (
            <li>
              <Acceso
                href="/ventas/precios"
                icono={<Calculator size={20} strokeWidth={1.75} />}
                titulo="Consulta de precios"
                descripcion="Precio por lista y presentación con descuento por volumen, IVA y el descuento máximo que admite el margen."
              />
            </li>
          )}
          {tienePermiso('costos:leer') && (
            <li>
              <Acceso
                href="/ventas/listas"
                icono={<Tags size={20} strokeWidth={1.75} />}
                titulo="Listas de precios"
                descripcion="Tarifas por segmento, ajustes masivos, descuentos por volumen e historial, con piso de margen mínimo (RF-12)."
              />
            </li>
          )}
        </ul>
        <section aria-labelledby="titulo-pendientes">
          <h2 id="titulo-pendientes" className="mb-3 text-sm font-semibold text-nh-strong">
            Próximas pantallas del módulo
          </h2>
          <ul className="grid gap-3 md:grid-cols-2">
            {PENDIENTES.map((p) => (
              <li key={p.titulo}>
                <Card icono={<p.icono size={20} strokeWidth={1.75} />} titulo={p.titulo} descripcion={p.descripcion} extra={<Badge tono="alerta">{p.hito}</Badge>} className="h-full" />
              </li>
            ))}
          </ul>
        </section>
        <p className="flex items-center gap-1.5 text-[12px] text-nh-muted">
          <ClipboardList size={13} aria-hidden /> El margen mínimo de cada categoría se define en Inventario → Maestros → Categorías.
        </p>
      </div>
    </ProtegerModulo>
  );
}