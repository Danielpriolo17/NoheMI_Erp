import type { Metadata } from 'next';
import { Suspense } from 'react';
import { MarcoAcceso } from '@/components/sesion/MarcoAcceso';
import { FormularioLogin } from './FormularioLogin';

export const metadata: Metadata = { title: 'Iniciar sesión' };

export default function PaginaLogin() {
  return (
    <MarcoAcceso titulo="Iniciar sesión" subtitulo="Ingrese con su usuario asignado.">
      <Suspense>
        <FormularioLogin />
      </Suspense>
    </MarcoAcceso>
  );
}