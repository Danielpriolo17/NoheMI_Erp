import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
// Fuentes autoalojadas (sin Google Fonts): el POS debe cargar sin internet (RNF-02)
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import './globals.css';
import { SesionProvider } from '@/lib/sesion/SesionProvider';

export const metadata: Metadata = {
  title: { default: 'NoheMI · ERP + POS Ferretero', template: '%s · NoheMI' },
  description: 'Sistema integral ERP y Punto de Venta para ferretería y centro de materiales de construcción.',
  applicationName: 'NoheMI',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#0B214A',
  colorScheme: 'dark',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es-CO" className="dark">
      <body>
        <SesionProvider>{children}</SesionProvider>
      </body>
    </html>
  );
}