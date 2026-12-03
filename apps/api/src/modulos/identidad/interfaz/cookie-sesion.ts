import type { Entorno } from '../../../config/entorno';

/** En HTTPS se usa el prefijo __Host- (sin Domain, Path=/, Secure obligatorio). */
export const nombreCookieSesion = (e: Pick<Entorno, 'COOKIE_SEGURA'>): string => (e.COOKIE_SEGURA ? '__Host-nh_sesion' : 'nh_sesion');

export const opcionesCookieSesion = (e: Pick<Entorno, 'COOKIE_SEGURA'>) =>
  ({ httpOnly: true, sameSite: 'strict', secure: e.COOKIE_SEGURA, path: '/' }) as const;