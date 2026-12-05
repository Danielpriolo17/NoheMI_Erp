'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { Building2, ChevronRight, FileDigit, MonitorCog, Smartphone, UsersRound } from 'lucide-react';
import { Badge, Card } from '@nohemi/ui';
import { RegistroAutorizaciones } from '@/components/autorizacion/RegistroAutorizaciones';
import { Migas } from '@/components/comun/Migas';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { useSesion, useSesionActiva } from '@/lib/sesion/SesionProvider';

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
  { titulo: 'Usuarios y roles', descripcion: 'Alta de empleados, perfiles RBAC, horarios y sucursales (RF-01).', icono: UsersRound },
  { titulo: 'Sedes, bodegas y ubicaciones', descripcion: 'Estructura multisede y mapa de ubicaciones (RF-02).', icono: Building2 },
] as const;

export default function PaginaSeguridad() {
  const sesion = useSesionActiva();
  const { tienePermiso } = useSesion();
  return (
    <ProtegerModulo slug="seguridad">
      <div className="mx-auto max-w-6xl space-y-6">
        <Migas items={[{ titulo: 'Inicio', href: '/' }, { titulo: 'Seguridad y Parámetros' }]} />
        <header>
          <h1 className="text-xl font-semibold text-nh-strong">Módulo 1 · Seguridad y Parámetros</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">Numeración fiscal, terminales, autorizaciones de supervisor y bitácora.</p>
        </header>

        <ul className="grid gap-3 md:grid-cols-3">
          {tienePermiso('fiscal:leer') && (
            <li>
              <Acceso
                href="/seguridad/fiscal"
                icono={<FileDigit size={20} strokeWidth={1.75} />}
                titulo="Consecutivos fiscales"
                descripcion="Resoluciones DIAN, rangos por caja y alertas al 85 % o 15 días del vencimiento (RF-03)."
              />
            </li>
          )}
          {tienePermiso('seguridad:leer') && (
            <li>
              <Acceso
                href="/seguridad/terminales"
                icono={<MonitorCog size={20} strokeWidth={1.75} />}
                titulo="Terminales y cajas"
                descripcion="Estaciones POS, bodega de descarga, tope de efectivo y periféricos (RF-04)."
              />
            </li>
          )}
          {sesion.usuario.esSupervisor && (
            <li>
              <Acceso
                href="/pin-supervisor"
                icono={<Smartphone size={20} strokeWidth={1.75} />}
                titulo="Mi PIN de supervisor"
                descripcion="Inscriba o cambie la aplicación autenticadora con la que autoriza acciones en caja."
              />
            </li>
          )}
        </ul>

        {tienePermiso('auditoria:leer') && <RegistroAutorizaciones />}

        <section aria-labelledby="titulo-pendientes">
          <h2 id="titulo-pendientes" className="mb-3 text-sm font-semibold text-nh-strong">Próximas pantallas del módulo</h2>
          <ul className="grid gap-3 md:grid-cols-2">
            {PENDIENTES.map((p) => (
              <li key={p.titulo}>
                <Card icono={<p.icono size={20} strokeWidth={1.75} />} titulo={p.titulo} descripcion={p.descripcion} extra={<Badge tono="alerta">Pendiente</Badge>} className="h-full" />
              </li>
            ))}
          </ul>
        </section>
      </div>
    </ProtegerModulo>
  );
}