'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { ArrowRightLeft, Barcode, Boxes, ChevronRight, ClipboardCheck, ClipboardList, FileText, Fingerprint, FolderTree, History, PackageCheck, PackagePlus, Scissors, ScissorsLineDashed, ShoppingCart, Truck, Warehouse } from 'lucide-react';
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
          <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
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
                href="/inventario/existencias"
                icono={<Warehouse size={20} strokeWidth={1.75} />}
                titulo="Existencias"
                descripcion="Saldo por bodega en unidad base y empaques equivalentes, valorizado según su rol (RF-06)."
              />
            </li>
            <li>
              <Acceso
                href="/inventario/kardex"
                icono={<History size={20} strokeWidth={1.75} />}
                titulo="Kardex valorizado"
                descripcion="Movimientos inalterables con costo promedio ponderado, exportables a Excel (RF-09)."
              />
            </li>
            {(tienePermiso('ajustes:crear') || tienePermiso('ajustes:leer') || tienePermiso('ajustes:aprobar')) && (
              <li>
                <Acceso
                  href="/inventario/ajustes"
                  icono={<ClipboardList size={20} strokeWidth={1.75} />}
                  titulo="Ajustes de inventario"
                  descripcion="Inventario inicial, mermas, roturas y robos con aprobación de gerencia (RF-11)."
                />
              </li>
            )}
            {tienePermiso('compras:leer') && (
              <li>
                <Acceso
                  href="/inventario/compras"
                  icono={<FileText size={20} strokeWidth={1.75} />}
                  titulo="Órdenes de compra"
                  descripcion="Borrador, aprobación por otro gerente e impresión para el proveedor. La bodega las ve a ciegas (RF-08)."
                />
              </li>
            )}
            {tienePermiso('recepcion:leer') && (
              <li>
                <Acceso
                  href="/inventario/recepciones"
                  icono={<PackageCheck size={20} strokeWidth={1.75} />}
                  titulo="Recepciones"
                  descripcion="Conteo ciego contra la OC, acta de discrepancias, costo con flete y causación en Cuentas por Pagar (RF-08)."
                />
              </li>
            )}
            {tienePermiso('traslados:leer') && (
              <li>
                <Acceso
                  href="/inventario/traslados"
                  icono={<ArrowRightLeft size={20} strokeWidth={1.75} />}
                  titulo="Traslados entre bodegas"
                  descripcion="Despacho con guía, mercancía en tránsito, conteo ciego en destino y faltantes en investigación (RF-10)."
                />
              </li>
            )}
            {tienePermiso('compras:leer') && (
              <li>
                <Acceso
                  href="/inventario/proveedores"
                  icono={<Truck size={20} strokeWidth={1.75} />}
                  titulo="Proveedores"
                  descripcion="NIT con dígito de verificación, plazos, tiempos de entrega y descuentos pactados (RF-08)."
                />
              </li>
            )}
            {tienePermiso('compras:leer') && (
              <li>
                <Acceso
                  href="/inventario/reposicion"
                  icono={<ShoppingCart size={20} strokeWidth={1.75} />}
                  titulo="Sugerencias de compra"
                  descripcion="Quiebres de stock frente a mínimo, máximo y días de reposición, con la compra en empaques (RF-09)."
                />
              </li>
            )}
            {tienePermiso('ajustes:crear') && (
              <li>
                <Acceso
                  href="/inventario/mermas/nueva"
                  icono={<Scissors size={20} strokeWidth={1.75} />}
                  titulo="Registrar merma de corte"
                  descripcion="Retazos y apertura de empaques, descontados al instante dentro del tope de la categoría (CB-05)."
                />
              </li>
            )}
            {tienePermiso('ajustes:leer') && (
              <li>
                <Acceso
                  href="/inventario/mermas"
                  icono={<ScissorsLineDashed size={20} strokeWidth={1.75} />}
                  titulo="Control de mermas"
                  descripcion="Merma del mes por SKU frente a su tope y SKU bloqueados por exceso (CB-05)."
                />
              </li>
            )}
            <li>
              <Acceso
                href="/inventario/series"
                icono={<Fingerprint size={20} strokeWidth={1.75} />}
                titulo="Números de serie"
                descripcion="Ubicación, estado y certificado de trazabilidad imprimible por serie (RF-09)."
              />
            </li>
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