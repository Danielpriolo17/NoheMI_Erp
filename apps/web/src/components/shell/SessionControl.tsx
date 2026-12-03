import { UserRound } from 'lucide-react';

/**
 * Control de sesión / turno de caja (alto contraste). En el Hito 1.3 se conecta
 * a la sesión autenticada (usuario, rol, terminal y estado del turno).
 */
export function SessionControl() {
  return (
    <button
      type="button"
      aria-disabled="true"
      title="El inicio de sesión se habilita en el Hito 1.3"
      className="ml-1 inline-flex h-8 shrink-0 cursor-not-allowed items-center gap-2 rounded-md bg-white px-2.5 text-[13px] font-semibold text-nh-header"
    >
      <UserRound size={16} strokeWidth={2} aria-hidden />
      <span className="hidden sm:inline">Sin sesión</span>
      <span className="hidden font-normal text-nh-header/60 lg:inline">· Turno cerrado</span>
    </button>
  );
}