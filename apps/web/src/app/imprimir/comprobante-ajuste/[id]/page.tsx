import type { Metadata } from 'next';
import { RequiereSesion } from '@/components/sesion/RequiereSesion';
import { ComprobanteAjuste } from './ComprobanteAjuste';

export const metadata: Metadata = { title: 'Comprobante de ajuste' };

/** Fuera del shell de la aplicación: la página es solo el comprobante contable. */
export default async function PaginaComprobanteAjuste({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequiereSesion>
      <ComprobanteAjuste id={id} />
    </RequiereSesion>
  );
}