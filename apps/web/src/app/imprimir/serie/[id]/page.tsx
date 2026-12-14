import type { Metadata } from 'next';
import { RequiereSesion } from '@/components/sesion/RequiereSesion';
import { HojaCertificado } from './HojaCertificado';

export const metadata: Metadata = { title: 'Certificado de trazabilidad' };

/** Fuera del shell de la aplicación: la página es solo el papel a imprimir. */
export default async function PaginaCertificadoSerie({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequiereSesion>
      <HojaCertificado id={id} />
    </RequiereSesion>
  );
}