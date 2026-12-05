'use client';

import Link from 'next/link';
import { Building2, ChevronRight, FileDigit, Smartphone, UsersRound } from 'lucide-react';
import { Badge, Card } from '@nohemi/ui';
import { RegistroAutorizaciones } from '@/components/autorizacion/RegistroAutorizaciones';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { useSesion, useSesionActiva } from '@/lib/sesion/SesionProvider';

const PROXIMOS = [
  { titulo: 'Consecutivos fiscales y terminales', descripcion: 'Resoluciones, rangos y alertas al 85 % (RF-03).', hito: 'Hito 1.3-D', icono: FileDigit },
  { titulo: 'Usuarios y roles', descripcion: 'Alta de empleados, perfiles RBAC, horarios y sucursales (RF-01).', hito: 'Pendiente', icono: UsersRound },
  { titulo: 'Sedes, bodegas y ubicaciones', descripcion: 'Estructura multisede y mapa de ubicaciones (RF-02).', hito: 'Pendiente', icono: Building2 },
] as const;

export default function PaginaSeguridad() {
  const sesion = useSesionActiva();
  const { tienePermiso } = useSesion();
  return (
    <ProtegerModulo slug="seguridad">
      <div className="mx-auto max-w-6xl space-y-6">
        <nav aria-label="Ruta de navegación" className="text-[12px] text-nh-muted">
          <Link href="/" className="hover:text-nh-text">Inicio</Link>
          <span className="mx-1.5" aria-hidden>/</span>
          <span className="text-nh-text">Seguridad y Parámetros</span>
        </nav>
        <header>
          <h1 className="text-xl font-semibold text-nh-strong">Módulo 1 · Seguridad y Parámetros</h1>
          <p className="mt-0.5 text-[13px] text-nh-muted">Autorizaciones de supervisor, bitácora y parámetros del sistema.</p>
        </header>

        {sesion.usuario.esSupervisor && (
          <Link href="/pin-supervisor" className="group block rounded-md [&>section]:transition-colors hover:[&>section]:border-nh-primary/60">
            <Card
              icono={<Smartphone size={20} strokeWidth={1.75} />}
              titulo="Mi PIN de supervisor"
              descripcion="Inscriba o cambie la aplicación autenticadora con la que autoriza acciones en caja."
              extra={<ChevronRight size={16} className="shrink-0 text-nh-muted transition-transform group-hover:translate-x-0.5" aria-hidden />}
            />
          </Link>
        )}

        {tienePermiso('auditoria:leer') && <RegistroAutorizaciones />}

        <section aria-labelledby="titulo-proximos">
          <h2 id="titulo-proximos" className="mb-3 text-sm font-semibold text-nh-strong">Próximas pantallas del módulo</h2>
          <ul className="grid gap-3 md:grid-cols-3">
            {PROXIMOS.map((p) => (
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