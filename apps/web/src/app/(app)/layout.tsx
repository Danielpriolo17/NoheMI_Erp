import type { ReactNode } from 'react';
import { AppShell } from '@/components/shell/AppShell';
import { RequiereSesion } from '@/components/sesion/RequiereSesion';
import { AutorizacionProvider } from '@/lib/autorizacion/AutorizacionProvider';

export default function LayoutAplicacion({ children }: { children: ReactNode }) {
  return (
    <RequiereSesion>
      <AutorizacionProvider>
        <AppShell>{children}</AppShell>
      </AutorizacionProvider>
    </RequiereSesion>
  );
}