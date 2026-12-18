/** Indicador de carga dentro del área de contenido. */
export function Cargando({ mensaje = 'Cargando…' }: { mensaje?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-16 text-[13px] text-nh-muted" role="status" aria-live="polite">
      <span className="size-3.5 animate-spin rounded-full border-2 border-nh-primary-bright border-t-transparent" aria-hidden />
      {mensaje}
    </div>
  );
}