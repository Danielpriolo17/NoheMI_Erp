/** Isotipo NoheMI: bloque constructivo en perspectiva (diseño propio). */
export function LogoNohemi({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <rect x="1" y="1" width="22" height="22" rx="5" fill="#1D63ED" />
      <path d="M6.5 17V7l5.5 6.2V7M12 13.2 17.5 7v10" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}