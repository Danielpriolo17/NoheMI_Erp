import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { LaboratorioAutorizaciones } from './LaboratorioAutorizaciones';

export const metadata: Metadata = { title: 'Laboratorio de autorizaciones' };

/** Solo en desarrollo: prueba el diálogo de supervisor antes de que existan las pantallas de Ventas y Caja. */
export default function PaginaLaboratorio() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <LaboratorioAutorizaciones />;
}