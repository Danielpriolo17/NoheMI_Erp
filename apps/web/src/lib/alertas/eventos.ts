/** Avisa a la campana del header que la numeración cambió y debe reconsultar sus alertas. */
export const EVENTO_ALERTAS = 'nh:alertas';

export const notificarCambioAlertas = (): void => {
  window.dispatchEvent(new Event(EVENTO_ALERTAS));
};