import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Concatena clases condicionales y resuelve conflictos de Tailwind (la última gana: `inline-flex` + `hidden` ⇒ `hidden`). */
export const cn = (...valores: ClassValue[]): string => twMerge(clsx(valores));