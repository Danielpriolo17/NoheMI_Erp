/**
 * Errores de dominio tipados. Nunca se lanzan en el núcleo: viajan por el
 * "riel de fallo" de Result<T, DomainError> hasta el adaptador HTTP.
 */
export type CodigoError =
  | 'VALIDACION'
  | 'STOCK_INSUFICIENTE'
  | 'SKU_BLOQUEADO'
  | 'INVARIANTE_INVENTARIO'
  | 'CUSTODIA_EXCEDIDA'
  | 'CAPACIDAD_EXCEDIDA'
  | 'UM_NO_HABILITADA'
  | 'DECIMALES_NO_PERMITIDOS'
  | 'MERMA_EXCEDIDA'
  | 'PRECIO_BAJO_COSTO'
  | 'MARGEN_MINIMO'
  | 'SIN_PRECIO'
  | 'KIT_INVALIDO'
  | 'SOD'
  | 'INMUTABLE'
  | 'PERIODO_CERRADO'
  | 'ANULACION_REQUIERE_NC'
  | 'QR_UTILIZADO'
  | 'TRANSICION_INVALIDA'
  | 'AUDITORIA_INMUTABLE'
  | 'REQUIERE_APROBACION'
  // Identidad y acceso (Módulo 1)
  | 'CREDENCIALES_INVALIDAS'
  | 'CUENTA_BLOQUEADA'
  | 'FUERA_DE_HORARIO'
  | 'SIN_ROLES'
  | 'TERMINAL_INVALIDA'
  | 'NO_AUTENTICADO'
  | 'PROHIBIDO'
  | 'ORIGEN_NO_PERMITIDO'
  | 'CAMBIO_CLAVE_REQUERIDO'
  // Autorizaciones de supervisor (RF-01)
  | 'AUTORIZACION_RECHAZADA'
  | 'PIN_BLOQUEADO'
  | 'APROBACION_INVALIDA'
  // Parámetros fiscales y terminales (RF-03, RF-04)
  | 'NO_ENCONTRADO'
  | 'DUPLICADO'
  | 'RANGO_SOLAPADO'
  | 'SIN_NUMERACION'
  | 'NUMERACION_AGOTADA'
  | 'RESOLUCION_NO_VIGENTE'
  // Catálogo (RF-05): otro usuario modificó el registro antes de guardar
  | 'VERSION_DESACTUALIZADA';

export interface DomainError {
  readonly codigo: CodigoError;
  readonly mensaje: string;
  readonly detalle?: Readonly<Record<string, string | number | boolean | null>>;
}

export const domainError = (
  codigo: CodigoError,
  mensaje: string,
  detalle?: Readonly<Record<string, string | number | boolean | null>>,
): DomainError => (detalle === undefined ? { codigo, mensaje } : { codigo, mensaje, detalle });

/** Traducción de los SQLSTATE propios de la migración `invariantes` (clase NH). */
export const SQLSTATE_DOMINIO: Readonly<Record<string, CodigoError>> = {
  NH010: 'SOD',
  NH020: 'INMUTABLE',
  NH030: 'PERIODO_CERRADO',
  NH040: 'ANULACION_REQUIERE_NC',
  NH050: 'MERMA_EXCEDIDA',
  NH060: 'QR_UTILIZADO',
  NH070: 'AUDITORIA_INMUTABLE',
  NH080: 'TRANSICION_INVALIDA',
  NH090: 'CUSTODIA_EXCEDIDA',
  NH091: 'CAPACIDAD_EXCEDIDA',
};

/** Restricciones CHECK cuyo nombre se traduce a un código de dominio específico. */
export const CHECK_DOMINIO: Readonly<Record<string, CodigoError>> = {
  inventario_saldo_no_negativo_chk: 'STOCK_INSUFICIENTE',
  inventario_saldo_cuadre_chk: 'INVARIANTE_INVENTARIO',
  custodia_no_sobre_entrega_chk: 'CUSTODIA_EXCEDIDA',
  aprobacion_sod_chk: 'SOD',
  sangria_doble_firma_chk: 'SOD',
};

export function codigoDesdePostgres(sqlstate: string | undefined, constraint: string | undefined): CodigoError | null {
  if (sqlstate && SQLSTATE_DOMINIO[sqlstate]) return SQLSTATE_DOMINIO[sqlstate] ?? null;
  if (sqlstate === '23514' && constraint && CHECK_DOMINIO[constraint]) return CHECK_DOMINIO[constraint] ?? null;
  return null;
}