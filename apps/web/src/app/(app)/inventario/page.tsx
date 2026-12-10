'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { ArrowRightLeft, Barcode, Boxes, ChevronRight, ClipboardCheck, FolderTree, History, PackagePlus, Truck } from 'lucide-react';
import { Badge, Card } from '@nohemi/ui';
import { Migas } from '@/components/comun/Migas';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { useSesion } from '@/lib/sesion/SesionProvider';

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

const PENDIENTES = [
  { titulo: 'Kardex y existencias', descripcion: 'Movimientos valorizados con costo promedio, fraccionamiento, mermas y seriales (RF-06, RF-09).', icono: History, hito: 'Hito 2.2' },
  { titulo: 'Compras y recepción ciega', descripcion: 'Órdenes de compra, recepción sin cantidades esperadas y novedades (RF-08).', icono: Truck, hito: 'Hito 2.3' },
  { titulo: 'Traslados entre bodegas', descripcion: 'Despacho, mercancía en tránsito y recepción en destino (RF-10).', icono: ArrowRightLeft, hito: 'Hito 2.4' },
  { titulo: 'Conteos cíclicos ABC y ajustes', descripcion: 'Conteo ciego, reconteo por tolerancia y ajustes autorizados (RF-11).', icono: ClipboardCheck, hito: 'Hito 2.5' },
] as const;

export default function PaginaInventario() {
  const { tienePermiso } = useSesion();
  return (
    <ProtegerModulo slug="inventario">
      <div className="mx-auto max-w-6xl space-y-6">
        <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Inventario y Compras' }]} />
        <header>
          <h1 className="text-xl font-semibold text-nh-strong">Módulo 2 · Inventario y Compras</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">Catálogo maestro, presentaciones por unidad de medida, existencias, compras y control de bodega.</p>
        </header>

        {tienePermiso('catalogo:leer') && (
          <ul className="grid gap-3 md:grid-cols-2">
            <li>
              <Acceso
                href="/inventario/productos"
                icono={<Boxes size={20} strokeWidth={1.75} />}
                titulo="Catálogo de productos"
                descripcion="Búsqueda por SKU, código o especificación; ficha, kits, sustitutos y complementarios (RF-05, RF-07)."
              />
            </li>
            {tienePermiso('catalogo:crear') && (
              <li>
                <Acceso
                  href="/inventario/productos/nuevo"
                  icono={<PackagePlus size={20} strokeWidth={1.75} />}
                  titulo="Nuevo producto"
                  descripcion="Producto o kit, con presentaciones de compra y venta, factores de conversión y códigos (RF-06, RF-07)."
                />
              </li>
            )}
            <li>
              <Acceso
                href="/inventario/etiquetas"
                icono={<Barcode size={20} strokeWidth={1.75} />}
                titulo="Etiquetas de código de barras"
                descripcion="Adhesivos de producto y rótulos de góndola listos para imprimir (RF-05)."
              />
            </li>
            <li>
              <Acceso
                href="/inventario/maestros"
                icono={<FolderTree size={20} strokeWidth={1.75} />}
                titulo="Categorías, marcas y unidades"
                descripcion="Árbol de categorías con topes de merma, margen mínimo y tolerancia de conteo."
              />
            </li>
          </ul>
        )}

        <section aria-labelledby="titulo-pendientes">
          <h2 id="titulo-pendientes" className="mb-3 text-sm font-semibold text-nh-strong">Próximas pantallas del módulo</h2>
          <ul className="grid gap-3 md:grid-cols-2">
            {PENDIENTES.map((p) => (
              <li key={p.titulo}>
                <Card icono={<p.icono size={20} strokeWidth={1.75} />} titulo={p.titulo} descripcion={p.descripcion} extra={<Badge tono="alerta">{p.hito}</Badge>} className="h-full" />
              </li>
            ))}
          </ul>
        </section>
      </div>
    </ProtegerModulo>
  );
}