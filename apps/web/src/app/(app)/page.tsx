'use client';

import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { Badge, Card, KpiRow } from '@nohemi/ui';
import { useModulosPermitidos } from '@/lib/sesion/modulos';
import { useSesionActiva } from '@/lib/sesion/SesionProvider';

export default function Inicio() {
  const modulos = useModulosPermitidos();
  const sesion = useSesionActiva();
  return (
    <div className="mx-auto max-w-7xl space-y-8">
      <header>
        <p className="text-[12px] font-medium uppercase tracking-wider text-nh-muted">Centro de operaciones · Hola, {sesion.usuario.nombre.split(' ')[0]}</p>
        <h1 className="mt-1 text-2xl font-semibold text-nh-strong">NoheMI · ERP + POS Ferretero</h1>
        <p className="mt-2 max-w-2xl text-[13px] leading-5 text-nh-muted">
          Plataforma unificada de inventario, caja, cartera, logística y rentabilidad. Seleccione un módulo o use{' '}
          <span className="font-mono text-nh-text">Ctrl K</span> para navegar con el teclado.
        </p>
      </header>

      <KpiRow
        items={[
          { etiqueta: 'Módulos habilitados', valor: `${modulos.length} / 7` },
          { etiqueta: 'Requerimientos funcionales', valor: '31' },
          { etiqueta: 'Casos de borde', valor: '7' },
          { etiqueta: 'Hito en curso', valor: '1.3', tono: 'exito' },
        ]}
      />

      <section aria-labelledby="titulo-modulos">
        <h2 id="titulo-modulos" className="mb-3 text-sm font-semibold text-nh-strong">Módulos</h2>
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {modulos.map((m) => (
            <li key={m.slug}>
              <Link href={`/${m.slug}`} className="group block h-full rounded-md [&>section]:h-full [&>section]:transition-colors hover:[&>section]:border-nh-primary/60">
                <Card
                  icono={<m.icono size={20} strokeWidth={1.75} />}
                  titulo={`${m.numero}. ${m.titulo}`}
                  descripcion={m.descripcion}
                  extra={<ChevronRight size={16} className="shrink-0 text-nh-muted transition-transform group-hover:translate-x-0.5" aria-hidden />}
                >
                  <div className="flex items-center gap-2">
                    <Badge tono="neutro">{m.requerimientos}</Badge>
                    <Badge tono={m.hito.startsWith('Hito 1') ? 'exito' : 'primario'}>{m.hito}</Badge>
                  </div>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}