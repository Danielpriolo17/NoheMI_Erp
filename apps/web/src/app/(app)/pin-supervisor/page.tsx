import type { Metadata } from 'next';
import Link from 'next/link';
import { InscripcionTotp } from '@/components/autorizacion/InscripcionTotp';

export const metadata: Metadata = { title: 'PIN de supervisor' };

export default function PaginaPinSupervisor() {
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <nav aria-label="Ruta de navegación" className="text-[12px] text-nh-muted">
        <Link href="/" className="hover:text-nh-text">Inicio</Link>
        <span className="mx-1.5" aria-hidden>/</span>
        <span className="text-nh-text">PIN de supervisor</span>
      </nav>
      <header>
        <h1 className="text-xl font-semibold text-nh-strong">PIN de supervisor</h1>
        <p className="mt-0.5 text-[13px] text-nh-muted">Configure su aplicación autenticadora para autorizar acciones excepcionales en caja (RF-01).</p>
      </header>
      <InscripcionTotp />
    </div>
  );
}