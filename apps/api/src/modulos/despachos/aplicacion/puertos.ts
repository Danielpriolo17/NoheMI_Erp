import type {
  CambioRutaValidado, DatosVehiculoValidados, DatosZonaValidados, EstadoRuta, FiltroPendientesValidado, FiltroRutasValidado, ListaRutas, NuevaRutaValidada,
  OpcionesDespacho, PendientesDespacho, RutaDetalle, Vehiculo, Zona,
} from '@nohemi/contracts';
import type { DomainError, Result } from '@nohemi/domain-core';

export const DESPACHOS = Symbol('DESPACHOS');

export interface AlcanceDespachos {
  /** null: todas las sedes. */
  readonly sucursales: readonly string[] | null;
  /** Solo las rutas de este conductor (alcance propio). */
  readonly conductorId: string | null;
}

export type RutaBruta = Omit<RutaDetalle, 'permisos'> & { readonly conductorId: string };

export interface VehiculoBruto extends Vehiculo {
  /** Mayor carga de sus rutas planeadas o en cargue: no se puede bajar la capacidad de ahí. */
  readonly cargaComprometida: { readonly pesoKg: string; readonly volumenM3: string };
}

export interface DespachosRepositorio {
  zonas(): Promise<Zona[]>;
  guardarZona(id: string | null, d: DatosZonaValidados): Promise<Result<Zona, DomainError>>;
  vehiculos(): Promise<VehiculoBruto[]>;
  vehiculo(id: string): Promise<VehiculoBruto | null>;
  guardarVehiculo(id: string | null, d: DatosVehiculoValidados): Promise<Result<Vehiculo, DomainError>>;
  esTransportador(terceroId: string): Promise<boolean>;
  opciones(sucursales: readonly string[] | null): Promise<OpcionesDespacho>;
  /** Activo y con rol de conductor; con la ruta que lo ocupa, si la hay. */
  conductor(id: string): Promise<{ readonly id: string; readonly nombre: string; readonly enRuta: string | null } | null>;
  /**
   * Domicilios alistados antes de existir las rutas que aún no tienen orden de salida: se crea la
   * suya para que se puedan despachar. Devuelve cuántas creó.
   */
  regularizarDomicilios(codigo: (salidaId: string, numero: string) => string): Promise<number>;
  pendientes(f: FiltroPendientesValidado, sucursales: readonly string[] | null): Promise<PendientesDespacho>;
  /** Entregas de domicilio por despachar con su sede, para validar antes de crear o cambiar una ruta. */
  entregas(ids: readonly string[]): Promise<{ readonly id: string; readonly numero: string; readonly sucursalId: string; readonly disponible: boolean; readonly rutaId: string | null; readonly pesoKg: string; readonly volumenM3: string }[]>;
  listarRutas(f: FiltroRutasValidado, a: AlcanceDespachos): Promise<ListaRutas>;
  ruta(id: string): Promise<RutaBruta | null>;
  crearRuta(d: NuevaRutaValidada, usuarioId: string): Promise<Result<{ id: string; numero: string }, DomainError>>;
  cambiarRuta(id: string, d: CambioRutaValidado): Promise<Result<true, DomainError>>;
  cambiarEstado(
    id: string,
    desde: EstadoRuta,
    a: 'EN_CARGUE' | 'PLANEADA',
    usuarioId: string,
    ahora: Date,
  ): Promise<Result<true, DomainError>>;
  anularRuta(id: string, motivo: string, usuarioId: string, ahora: Date): Promise<Result<{ liberadas: number }, DomainError>>;
  /** Ruta en cargue o en camino que ocupa el vehículo o el conductor (sin contar `exceptoRutaId`). */
  ocupacion(vehiculoId: string, conductorId: string, exceptoRutaId: string): Promise<{ readonly vehiculo: string | null; readonly conductor: string | null }>;
  cargaConsolidada(rutaId: string): Promise<{ sku: string; nombre: string; unidad: string; cantidadBase: string; pesoKg: string }[]>;
}