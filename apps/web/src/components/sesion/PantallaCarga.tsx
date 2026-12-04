import { LogoNohemi } from '@/components/shell/LogoNohemi';

export function PantallaCarga({ mensaje }: { mensaje: string }) {
  return (
    <div className="flex h-dvh flex-col items-center justify-center gap-4" role="status" aria-live="polite">
      <LogoNohemi size={36} />
      <div className="flex items-center gap-2 text-[13px] text-nh-muted">
        <span className="size-3.5 animate-spin rounded-full border-2 border-nh-primary-bright border-t-transparent" aria-hidden />
        {mensaje}
      </div>
    </div>
  );
}