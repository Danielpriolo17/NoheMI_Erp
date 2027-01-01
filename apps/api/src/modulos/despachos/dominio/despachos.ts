/**
 * RF-16 · Reglas de despacho: qué se puede hacer con una ruta según su estado, la carga contra la
 * capacidad del vehículo (toneladas y m³), la fecha de la planilla y el cambio de entregas de una
 * ruta planeada. Funciones puras.
 */
import type { EstadoRuta } from '@nohemi/contracts';
import { type DomainError, type Result, dec, domainError, err, ok } from '@nohemi/domain-core';

export interface Carga {
  readonly pesoKg: string;
  readonly volumenM3: string;
}

export interface Capacidad {
  readonly placa: string;
  readonly capacidadKg: string;
  readonly capacidadM3: string;
}

const numero = (v: string, decimales: number) =>
  Number(v).toLocaleString('es-CO', { minimumFractionDigits: decimales, maximumFractionDigits: decimales });

/** La carga cabe en el vehículo en peso y en volumen. */
export function validarCapacidad(carga: Carga, v: Capacidad): Result<true, DomainError> {
  const kg = dec(carga.pesoKg);
  const m3 = dec(carga.volumenM3);
  if (kg.lte(dec(v.capacidadKg)) && m3.lte(dec(v.capacidadM3))) return ok(true);
  return err(
    domainError(
      'CAPACIDAD_EXCEDIDA',
      `La carga (${numero(carga.pesoKg, 2)} kg · ${numero(carga.volumenM3, 3)} m³) supera la capacidad de ${v.placa} (${numero(v.capacidadKg, 2)} kg · ${numero(v.capacidadM3, 3)} m³)`,
      { pesoKg: carga.pesoKg, volumenM3: carga.volumenM3, capacidadKg: v.capacidadKg, capacidadM3: v.capacidadM3 },
    ),
  );
}

/** Suma de la carga de varias entregas. */
export function sumarCarga(entregas: readonly Carga[]): Carga {
  return {
    pesoKg: entregas.reduce((a, e) => a.plus(dec(e.pesoKg)), dec(0)).toFixed(2),
    volumenM3: entregas.reduce((a, e) => a.plus(dec(e.volumenM3)), dec(0)).toFixed(3),
  };
}

/** Qué permite la ruta a quien planea. `validadas`: entregas que ya pasaron portería. */
export function permisosRuta(r: { readonly estado: EstadoRuta; readonly entregas: number; readonly validadas: number }, planea: boolean) {
  const sinSalir = r.validadas === 0;
  return {
    editar: planea && r.estado === 'PLANEADA',
    cargar: planea && r.estado === 'PLANEADA' && r.entregas > 0,
    volverAPlanear: planea && r.estado === 'EN_CARGUE' && sinSalir,
    anular: planea && (r.estado === 'PLANEADA' || (r.estado === 'EN_CARGUE' && sinSalir)),
  };
}

/** Una planilla se programa desde hoy y hasta `dias` adelante (fechas locales AAAA-MM-DD). */
export function validarFechaRuta(fecha: string, hoy: string, dias = 15): Result<true, DomainError> {
  const limite = new Date(`${hoy}T00:00:00Z`);
  limite.setUTCDate(limite.getUTCDate() + dias);
  if (fecha < hoy) return err(domainError('VALIDACION', 'La ruta no puede programarse en una fecha pasada', { campo: 'fecha' }));
  if (fecha > limite.toISOString().slice(0, 10)) return err(domainError('VALIDACION', `La ruta se programa con máximo ${dias} días de anticipación`, { campo: 'fecha' }));
  return ok(true);
}

/** Entregas que salen y entran al cambiar la lista de una ruta planeada. */
export function cambioEntregas(actuales: readonly string[], nuevas: readonly string[]): { salen: string[]; entran: string[] } {
  const a = new Set(actuales);
  const n = new Set(nuevas);
  return { salen: [...a].filter((x) => !n.has(x)), entran: [...n].filter((x) => !a.has(x)) };
}

/** Quien planea ve todas las rutas de sus sedes; el conductor (alcance propio), solo las suyas. */
export const veTodasLasRutas = (planea: boolean, alcanceLectura: string | undefined): boolean => planea || (alcanceLectura !== undefined && alcanceLectura !== 'PROPIO');