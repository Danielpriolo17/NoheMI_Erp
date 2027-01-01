import { Inject, Injectable } from '@nestjs/common';
import type { DatosVehiculoValidados, DatosZonaValidados, OpcionesDespacho, Vehiculo, Zona } from '@nohemi/contracts';
import { type AsyncResult, type DomainError, dec, domainError, err } from '@nohemi/domain-core';
import { AUDITORIA, type RegistroAuditoria } from '../../auditoria/auditoria.puerto';
import type { SesionUsuario } from '../../identidad/dominio/sesion';
import { validarCapacidad } from '../dominio/despachos';
import { DESPACHOS, type DespachosRepositorio } from './puertos';

/**
 * RF-16 · Maestros de reparto: zonas con su tarifa de flete por viaje y vehículos propios o
 * tercerizados con su capacidad. Un vehículo en una ruta en cargue o en camino no se inactiva, y
 * su capacidad no baja de la carga que ya tiene planeada.
 */
@Injectable()
export class AdministrarFlota {
  constructor(
    @Inject(DESPACHOS) private readonly repo: DespachosRepositorio,
    @Inject(AUDITORIA) private readonly auditoria: RegistroAuditoria,
  ) {}

  private sedes = (s: SesionUsuario) => (s.sucursales.length ? s.sucursales : null);

  opciones(s: SesionUsuario): Promise<OpcionesDespacho> {
    return this.repo.opciones(this.sedes(s));
  }

  zonas(): Promise<Zona[]> {
    return this.repo.zonas();
  }

  vehiculos(): Promise<Vehiculo[]> {
    return this.repo.vehiculos().then((l) => l.map(({ cargaComprometida: _c, ...v }) => v));
  }

  async guardarZona(s: SesionUsuario, id: string | null, d: DatosZonaValidados, ip: string): AsyncResult<Zona, DomainError> {
    if (s.sucursales.length > 0 && !s.sucursales.includes(d.sucursalId)) return err(domainError('PROHIBIDO', 'No opera en esa sede', { campo: 'sucursalId' }));
    const antes = id ? (await this.repo.zonas()).find((z) => z.id === id) : undefined;
    if (id && !antes) return err(domainError('NO_ENCONTRADO', 'La zona no existe'));
    const r = await this.repo.guardarZona(id, d);
    if (!r.ok) return r;
    await this.auditoria.registrar({
      modulo: 'DESPACHOS',
      accion: id ? 'EDITAR_ZONA' : 'CREAR_ZONA',
      entidad: 'zona',
      entidadId: r.value.id,
      documento: r.value.codigo,
      usuarioId: s.usuarioId,
      terminalId: s.terminal?.id ?? null,
      ip,
      valorAnterior: antes ? { nombre: antes.nombre, tarifaFleteBase: antes.tarifaFleteBase, estado: antes.estado } : null,
      valorNuevo: { nombre: r.value.nombre, tarifaFleteBase: r.value.tarifaFleteBase, estado: r.value.estado },
    });
    return r;
  }

  async guardarVehiculo(s: SesionUsuario, id: string | null, d: DatosVehiculoValidados, ip: string): AsyncResult<Vehiculo, DomainError> {
    const antes = id ? await this.repo.vehiculo(id) : null;
    if (id && !antes) return err(domainError('NO_ENCONTRADO', 'El vehículo no existe'));
    if (d.transportadorId && !(await this.repo.esTransportador(d.transportadorId))) {
      return err(domainError('VALIDACION', 'El transportador debe ser un proveedor activo', { campo: 'transportadorId' }));
    }
    if (antes) {
      if (d.estado === 'INACTIVO' && antes.enUso) return err(domainError('TRANSICION_INVALIDA', `El vehículo está en la ruta ${antes.enUso}: inactívelo cuando regrese`));
      // La capacidad no baja de lo que ya tiene planeado o cargado
      if (dec(antes.cargaComprometida.pesoKg).gt(0) || dec(antes.cargaComprometida.volumenM3).gt(0)) {
        const cabe = validarCapacidad(antes.cargaComprometida, { placa: d.placa, capacidadKg: d.capacidadKg, capacidadM3: d.capacidadM3 });
        if (!cabe.ok) return err(domainError('CAPACIDAD_EXCEDIDA', `No se puede reducir la capacidad: ${cabe.error.mensaje.charAt(0).toLowerCase()}${cabe.error.mensaje.slice(1)} en una ruta planeada`));
      }
    }
    const r = await this.repo.guardarVehiculo(id, d);
    if (!r.ok) return r;
    await this.auditoria.registrar({
      modulo: 'DESPACHOS',
      accion: id ? 'EDITAR_VEHICULO' : 'CREAR_VEHICULO',
      entidad: 'vehiculo',
      entidadId: r.value.id,
      documento: r.value.placa,
      usuarioId: s.usuarioId,
      terminalId: s.terminal?.id ?? null,
      ip,
      valorAnterior: antes ? { tipo: antes.tipo, capacidadKg: antes.capacidadKg, capacidadM3: antes.capacidadM3, estado: antes.estado } : null,
      valorNuevo: { tipo: r.value.tipo, capacidadKg: r.value.capacidadKg, capacidadM3: r.value.capacidadM3, estado: r.value.estado, transportador: r.value.transportador?.razonSocial ?? null },
    });
    return r;
  }
}