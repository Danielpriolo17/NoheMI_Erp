import type { EstadoRegistro, Perifericos, Sucursal, TipoTerminal } from '@nohemi/contracts';
import type { ConsecutivoActivo } from '../dominio/terminal';

interface Ref {
  readonly id: string;
  readonly codigo: string;
  readonly nombre: string;
}

export interface FilaTerminal {
  readonly id: string;
  readonly codigo: string;
  readonly nombre: string;
  readonly tipo: TipoTerminal;
  readonly sucursal: Ref;
  readonly bodegaDescarga: Ref | null;
  readonly topeEfectivo: string | null;
  readonly inactividadMinutos: number;
  readonly perifericos: Perifericos;
  readonly estado: EstadoRegistro;
}

export interface DatosTerminal {
  readonly nombre: string;
  readonly tipo: TipoTerminal;
  readonly sucursalId: string;
  readonly bodegaDescargaId: string | null;
  readonly topeEfectivo: string | null;
  readonly inactividadMinutos: number;
  readonly perifericos: Perifericos;
}

export interface TerminalesRepositorio {
  listar(): Promise<FilaTerminal[]>;
  consecutivosActivos(): Promise<ConsecutivoActivo[]>;
  listarSucursales(): Promise<Sucursal[]>;
  buscar(id: string): Promise<{ readonly id: string; readonly codigo: string; readonly sucursalId: string; readonly consecutivosPropios: number } | null>;
  existeCodigo(codigo: string): Promise<boolean>;
  buscarSucursal(id: string): Promise<{ readonly activa: boolean } | null>;
  buscarBodega(id: string): Promise<{ readonly sucursalId: string; readonly activa: boolean; readonly permiteFacturacion: boolean } | null>;
  crear(codigo: string, d: DatosTerminal): Promise<{ id: string }>;
  actualizar(id: string, d: DatosTerminal & { readonly estado: EstadoRegistro }): Promise<void>;
}

export const TERMINALES = Symbol('TERMINALES');