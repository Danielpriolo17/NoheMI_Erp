/**
 * Normaliza un KeyboardEvent a un combo canónico: "ctrl+k", "f2", "alt+3", "escape".
 * RNF-05: el POS debe operar 100 % con teclado (F1–F12, Enter, Esc).
 */
export function comboDesdeEvento(e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>): string {
  const partes: string[] = [];
  if (e.ctrlKey || e.metaKey) partes.push('ctrl');
  if (e.altKey) partes.push('alt');
  if (e.shiftKey) partes.push('shift');
  // Con Alt, `key` cambia según el layout (Alt+1 → "¡" en Mac); `code` es estable.
  const tecla = /^Digit\d$/.test(e.code) ? e.code.slice(5) : e.key.toLowerCase();
  partes.push(tecla === ' ' ? 'space' : tecla);
  return partes.join('+');
}

/** Teclas que se permiten aunque el foco esté en un campo de texto (flujo POS). */
export function esComboGlobal(combo: string): boolean {
  return /(^|\+)f([1-9]|1[0-2])$/.test(combo) || combo.startsWith('ctrl+') || combo.startsWith('alt+') || combo === 'escape';
}

export function enCampoEditable(objetivo: EventTarget | null): boolean {
  if (!(objetivo instanceof HTMLElement)) return false;
  const tag = objetivo.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || objetivo.isContentEditable;
}

/** Etiqueta legible para mostrar en <Kbd>. */
export function etiquetaCombo(combo: string): string {
  return combo
    .split('+')
    .map((p) => (p === 'ctrl' ? 'Ctrl' : p === 'alt' ? 'Alt' : p === 'shift' ? 'Shift' : p === 'escape' ? 'Esc' : p.toUpperCase()))
    .join(' ');
}