import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Hammer } from 'lucide-react';
import { Badge, Card, Kbd } from '@nohemi/ui';
import { ProtegerModulo } from '@/components/sesion/ProtegerModulo';
import { MODULOS, buscarModulo } from '@/config/navegacion';
import { etiquetaCombo } from '@/lib/atajos';

type Props = { params: Promise<{ modulo: string }> };

export const dynamicParams = false;

/** Módulos que ya tienen su propia página (app/(app)/<slug>/page.tsx). */
const CON_PAGINA_PROPIA = new Set(['seguridad', 'inventario', 'caja']);

export function generateStaticParams() {
  return MODULOS.filter((m) => !CON_PAGINA_PROPIA.has(m.slug)).map((m) => ({ modulo: m.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const m = buscarModulo((await params).modulo);
  return { title: m?.titulo ?? 'Módulo' };
}

export default async function PaginaModulo({ params }: Props) {
  const m = buscarModulo((await params).modulo);
  if (!m) notFound();

  return (
    <ProtegerModulo slug={m.slug}>
      <div className="mx-auto max-w-5xl space-y-6">
        <nav aria-label="Ruta de navegación" className="text-[12px] text-nh-muted">
          <Link href="/" className="hover:text-nh-text">Inicio</Link>
          <span className="mx-1.5" aria-hidden>/</span>
          <span className="text-nh-text">{m.titulo}</span>
        </nav>

        <header className="flex flex-wrap items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-md bg-nh-active text-nh-primary-bright">
            <m.icono size={20} strokeWidth={1.75} aria-hidden />
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-semibold text-nh-strong">
              Módulo {m.numero} · {m.titulo}
            </h1>
            <p className="mt-0.5 text-[13px] text-nh-muted">{m.descripcion}</p>
          </div>
          <div className="flex items-center gap-2">
            <Badge tono="neutro">{m.requerimientos}</Badge>
            <Kbd>{etiquetaCombo(`alt+${m.numero}`)}</Kbd>
          </div>
        </header>

        <Card
          icono={<Hammer size={20} strokeWidth={1.75} />}
          titulo={`Programado para el ${m.hito}`}
          descripcion="La navegación, los permisos y la estructura de datos de este módulo ya existen. Sus pantallas operativas se construyen en el hito indicado."
          extra={<Badge tono="alerta">Pendiente</Badge>}
        />
      </div>
    </ProtegerModulo>
  );
}