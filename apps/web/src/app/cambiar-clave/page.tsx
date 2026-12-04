import type { Metadata } from 'next';
import { MarcoAcceso } from '@/components/sesion/MarcoAcceso';
import { FormularioCambioClave } from './FormularioCambioClave';

export const metadata: Metadata = { title: 'Cambiar contraseña' };

export default function PaginaCambioClave() {
  return (
    <MarcoAcceso titulo="Cambiar contraseña" subtitulo="Defina una contraseña personal y segura.">
      <FormularioCambioClave />
    </MarcoAcceso>
  );
}