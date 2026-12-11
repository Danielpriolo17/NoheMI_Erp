/** Fecha contable (AAAA-MM-DD) del instante dado en la zona horaria del negocio. */
export const fechaContable = (ahora: Date, zonaHoraria: string): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: zonaHoraria, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ahora);