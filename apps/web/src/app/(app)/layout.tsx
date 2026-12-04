import type { ReactNode } from 'react';
import { AppShell } from '@/components/shell/AppShell';
import { RequiereSesion } from '@/components/sesion/RequiereSesion';

export default function LayoutAplicacion({ children }: { children: ReactNode }) {
  return (
    <RequiereSesion>
      <AppShell>{children}</AppShell>
    </RequiereSesion>
  );
}