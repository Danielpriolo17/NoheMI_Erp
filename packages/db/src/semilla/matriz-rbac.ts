/**
 * Matriz RBAC del SRS NoheMI §2, traducida a datos.
 *   L=leer · C=crear · E=editar · A=aprobar · N=anular · `*` ⇒ alcance PROPIO
 * Los roles PORTERO, CONDUCTOR y AUDITOR se agregaron en el análisis (Fase 1 §2).
 */
export type Accion = 'leer' | 'crear' | 'editar' | 'aprobar' | 'anular';
export type Alcance = 'PROPIO' | 'SUCURSAL' | 'GLOBAL';

export interface Recurso {
  readonly codigo: string;
  readonly modulo: string;
  readonly nombre: string;
}

/** Subprocesos de la matriz (filas). */
export const RECURSOS: readonly Recurso[] = [
  { codigo: 'seguridad', modulo: 'seguridad', nombre: 'Seguridad, roles y parámetros' },
  { codigo: 'fiscal', modulo: 'seguridad', nombre: 'Consecutivos y reglas fiscales' },
  { codigo: 'catalogo', modulo: 'inventario', nombre: 'Catálogo de productos (sin costos)' },
  { codigo: 'costos', modulo: 'inventario', nombre: 'Costos, márgenes y precios' },
  { codigo: 'compras', modulo: 'inventario', nombre: 'Órdenes de compra' },
  { codigo: 'recepcion', modulo: 'inventario', nombre: 'Recepción de mercancía' },
  { codigo: 'traslados', modulo: 'inventario', nombre: 'Traslados y toma física' },
  { codigo: 'ajustes', modulo: 'inventario', nombre: 'Ajustes de inventario' },
  { codigo: 'cotizaciones', modulo: 'ventas', nombre: 'Cotizaciones y preventa' },
  { codigo: 'facturacion', modulo: 'ventas', nombre: 'Facturación POS / electrónica' },
  { codigo: 'despachos', modulo: 'ventas', nombre: 'Despachos, rutas y entregas' },
  { codigo: 'devoluciones', modulo: 'ventas', nombre: 'Devoluciones y notas crédito' },
  { codigo: 'caja', modulo: 'caja', nombre: 'Apertura, cobro y arqueo ciego' },
  { codigo: 'sangrias', modulo: 'caja', nombre: 'Retiros / sangrías de efectivo' },
  { codigo: 'finanzas', modulo: 'cartera', nombre: 'Gastos, CxC (cartera) y CxP' },
  { codigo: 'nomina', modulo: 'nomina', nombre: 'Nómina, asistencia y comisiones' },
  { codigo: 'bi', modulo: 'bi', nombre: 'BI, rentabilidad y auditoría' },
];

const NOMBRE_ACCION: Record<Accion, string> = {
  leer: 'Consultar',
  crear: 'Crear',
  editar: 'Editar',
  aprobar: 'Aprobar / autorizar',
  anular: 'Anular',
};

/** Permisos especiales que no son celdas de la matriz. */
export const PERMISOS_ESPECIALES = [
  { codigo: 'porteria:validar_salida', modulo: 'ventas', descripcion: 'Validar QR de orden de salida en portería (CB-07 barrera 3)' },
  { codigo: 'aprobacion:otorgar', modulo: 'seguridad', descripcion: 'Autorizar acciones excepcionales con PIN dinámico de supervisor (RF-01)' },
  { codigo: 'auditoria:leer', modulo: 'bi', descripcion: 'Consultar la bitácora inmutable y verificar su cadena de hashes (RF-30)' },
] as const;

/** Capacidades de campo: controlan el enmascaramiento de datos sensibles. */
export const CAPACIDADES = [
  { codigo: 'campo:ver_costos', descripcion: 'Ver costos de compra y CPP' },
  { codigo: 'campo:ver_margenes', descripcion: 'Ver márgenes reales de rentabilidad' },
  { codigo: 'campo:ver_valorizado', descripcion: 'Ver existencias valorizadas' },
  { codigo: 'campo:ver_saldo_teorico_caja', descripcion: 'Ver el saldo teórico del arqueo (nunca el cajero)' },
] as const;

export const codigoPermiso = (recurso: string, accion: Accion): string => `${recurso}:${accion}`;

export function catalogoPermisos(): { codigo: string; tipo: 'ACCION' | 'CAMPO'; modulo: string; descripcion: string }[] {
  const acciones = RECURSOS.flatMap((r) =>
    (Object.keys(NOMBRE_ACCION) as Accion[]).map((a) => ({
      codigo: codigoPermiso(r.codigo, a),
      tipo: 'ACCION' as const,
      modulo: r.modulo,
      descripcion: `${NOMBRE_ACCION[a]} · ${r.nombre}`,
    })),
  );
  return [
    ...acciones,
    ...PERMISOS_ESPECIALES.map((p) => ({ ...p, tipo: 'ACCION' as const })),
    ...CAPACIDADES.map((c) => ({ ...c, tipo: 'CAMPO' as const, modulo: 'seguridad' })),
  ];
}

/**
 * Celda de la matriz en notación del SRS: "L*, C, E*" ⇒ leer PROPIO, crear GLOBAL, editar PROPIO.
 * Los comentarios entre paréntesis del SRS ("Ciega", "Con A", "Propio"…) se documentan aquí
 * y se aplican como reglas de negocio en cada caso de uso.
 */
export function parsearCelda(celda: string): Map<Accion, Alcance> {
  const mapa = new Map<Accion, Alcance>();
  const letras: Record<string, Accion> = { L: 'leer', C: 'crear', E: 'editar', A: 'aprobar', N: 'anular' };
  for (const token of celda.split(',').map((t) => t.trim()).filter(Boolean)) {
    const m = /^([LCEAN])(\*)?$/.exec(token);
    if (!m) throw new Error(`Celda RBAC inválida: "${celda}"`);
    mapa.set(letras[m[1] as string] as Accion, m[2] ? 'PROPIO' : 'GLOBAL');
  }
  return mapa;
}

export interface DefinicionRol {
  readonly codigo: string;
  readonly nombre: string;
  readonly descripcion: string;
  /** recurso → celda de la matriz */
  readonly matriz: Readonly<Record<string, string>>;
  readonly especiales?: readonly string[];
  readonly capacidades?: readonly string[];
}

export const ROLES: readonly DefinicionRol[] = [
  {
    codigo: 'CAJERO',
    nombre: 'Cajero',
    descripcion: 'Cobra preventas, factura y opera su turno de caja. Sin costos ni saldo teórico.',
    matriz: {
      catalogo: 'L*', cotizaciones: 'L*', facturacion: 'L*, C', despachos: 'L*',
      devoluciones: 'C*', // (Con A): requiere aprobación de supervisor
      caja: 'L*, C', sangrias: 'C*',
      finanzas: 'C*', // (Abono): solo recibos de abono a cartera
      nomina: 'L*', // (Propio)
    },
  },
  {
    codigo: 'VENDEDOR',
    nombre: 'Vendedor de mostrador',
    descripcion: 'Asesora, cotiza y genera preventas. No cobra.',
    matriz: {
      catalogo: 'L*', cotizaciones: 'L*, C, E*', facturacion: 'L*', despachos: 'L*',
      devoluciones: 'C*', // (Solic.): solo solicitud
      finanzas: 'L*', // (Cupo): consulta de cupo del cliente
      nomina: 'L*', bi: 'L*', // (Metas)
    },
  },
  {
    codigo: 'BODEGUERO',
    nombre: 'Bodeguero / Almacenista',
    descripcion: 'Recepción ciega, alistamiento, traslados y conteos. Sin costos.',
    matriz: {
      catalogo: 'L*, E*', compras: 'L*', // (Ciega): sin cantidades esperadas
      recepcion: 'L*, C', traslados: 'L*, C',
      ajustes: 'C*', // (Prop.): solo propuesta
      despachos: 'L*, E*',
      devoluciones: 'A*', // (Físico): aprueba el estado físico de la mercancía devuelta
      nomina: 'L*',
    },
  },
  {
    codigo: 'DESPACHADOR',
    nombre: 'Despachador / Logística',
    descripcion: 'Planifica rutas y despachos; registra fletes.',
    matriz: {
      catalogo: 'L*', recepcion: 'L*', traslados: 'L*, C*', facturacion: 'L*',
      despachos: 'L*, C, E', devoluciones: 'L*',
      finanzas: 'C*', // (Flete): liquidación de fletes
      nomina: 'L*', bi: 'L*', // (Rutas)
    },
  },
  {
    codigo: 'CONTADOR',
    nombre: 'Contador / Tesorería',
    descripcion: 'Control contable, tesorería, cartera y nómina.',
    matriz: {
      seguridad: 'L', fiscal: 'L, E', catalogo: 'L', costos: 'L', compras: 'L', recepcion: 'L',
      traslados: 'L', ajustes: 'L', cotizaciones: 'L', facturacion: 'L', despachos: 'L',
      devoluciones: 'L, A', caja: 'L, A', sangrias: 'L, A', finanzas: 'L, C, E, A',
      nomina: 'L, C, E', bi: 'L',
    },
    capacidades: ['campo:ver_costos', 'campo:ver_margenes', 'campo:ver_valorizado', 'campo:ver_saldo_teorico_caja'],
    especiales: ['aprobacion:otorgar'],
  },
  {
    codigo: 'ADMIN',
    nombre: 'Administrador / Gerencia',
    descripcion: 'Dirección general: parámetros, aprobaciones y anulaciones.',
    matriz: {
      seguridad: 'L, C, E, A', fiscal: 'L, C, E, A', catalogo: 'L, C, E', costos: 'L, C, E, A',
      compras: 'L, C, E, A, N', recepcion: 'L, A, N', traslados: 'L, C, E, A', ajustes: 'L, A, N',
      cotizaciones: 'L, C, E, A, N', facturacion: 'L, C, A, N', despachos: 'L, C, E, A, N',
      devoluciones: 'L, C, A, N', caja: 'L, A, N', sangrias: 'L, A', finanzas: 'L, C, E, A, N',
      nomina: 'L, C, E, A', bi: 'L, A',
    },
    capacidades: ['campo:ver_costos', 'campo:ver_margenes', 'campo:ver_valorizado', 'campo:ver_saldo_teorico_caja'],
    especiales: ['aprobacion:otorgar', 'auditoria:leer'],
  },
  {
    codigo: 'PORTERO',
    nombre: 'Portería / Vigilancia',
    descripcion: 'Valida una única vez el QR de salida contra la factura. Sin precios.',
    matriz: { despachos: 'L*' },
    especiales: ['porteria:validar_salida'],
  },
  {
    codigo: 'CONDUCTOR',
    nombre: 'Conductor / Transportador',
    descripcion: 'Ve su ruta asignada y registra firma y foto de entrega.',
    matriz: { despachos: 'L*, E*', nomina: 'L*' },
  },
  {
    codigo: 'AUDITOR',
    nombre: 'Auditor / Revisoría fiscal',
    descripcion: 'Lectura total y consola de auditoría. No crea ni modifica.',
    matriz: Object.fromEntries(RECURSOS.map((r) => [r.codigo, 'L'])),
    capacidades: ['campo:ver_costos', 'campo:ver_margenes', 'campo:ver_valorizado', 'campo:ver_saldo_teorico_caja'],
    especiales: ['auditoria:leer'],
  },
];

/**
 * Segregación estática: pares de permisos que NINGÚN usuario puede reunir
 * (validado por el trigger `nh_sod_estatica`). Ver Principio Rector Antifraude del SRS.
 */
export const CONFLICTOS_SOD: readonly { a: string; b: string; descripcion: string }[] = [
  { a: 'compras:crear', b: 'recepcion:crear', descripcion: 'Quien crea órdenes de compra no recibe mercancía' },
  { a: 'recepcion:crear', b: 'recepcion:aprobar', descripcion: 'Quien recibe no aprueba discrepancias de recepción' },
  { a: 'ajustes:crear', b: 'ajustes:aprobar', descripcion: 'Quien propone un ajuste de inventario no lo aprueba' },
  { a: 'caja:crear', b: 'caja:aprobar', descripcion: 'Quien opera la caja no aprueba su propio arqueo' },
  { a: 'sangrias:crear', b: 'sangrias:aprobar', descripcion: 'Quien entrega la sangría no la recibe' },
  { a: 'facturacion:crear', b: 'porteria:validar_salida', descripcion: 'Quien factura no libera la salida en portería' },
];