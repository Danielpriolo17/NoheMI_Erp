import { Inject, Injectable } from '@nestjs/common';
import type {
  EdicionProveedorValidada, IdProveedorCreado, ListaProveedores, NuevoProveedorValidado, ProveedorDetalle,
} from '@nohemi/contracts';
import { type AsyncResult, type DomainError, domainError, err, formatoNit, normalizarIdentificacion, ok } from '@nohemi/domain-core';
import { AUDITORIA, type RegistroAuditoria } from '../../auditoria/auditoria.puerto';
import type { SesionUsuario } from '../../identidad/dominio/sesion';
import { PROVEEDORES, type ProveedoresRepositorio } from './puertos';

const LIMITE = 100;

/**
 * RF-08 · Maestro de proveedores: identificación tributaria validada (NIT con DV de la DIAN)
 * y condiciones comerciales. Queda registrado quién lo creó: esa persona nunca podrá
 * autorizar pagos a ese proveedor (Principio Rector Antifraude, trigger nh_sod_pago_proveedor).
 */
@Injectable()
export class AdministrarProveedores {
  constructor(
    @Inject(PROVEEDORES) private readonly repo: ProveedoresRepositorio,
    @Inject(AUDITORIA) private readonly auditoria: RegistroAuditoria,
  ) {}

  async crear(s: SesionUsuario, d: NuevoProveedorValidado, ip: string): AsyncResult<IdProveedorCreado, DomainError> {
    // El NIT extranjero no tiene DV colombiano: se valida como documento alfanumérico
    const id = normalizarIdentificacion(d.tipoIdentificacion === 'NIT_EXTRANJERO' ? 'PASAPORTE' : d.tipoIdentificacion, d.numeroIdentificacion, d.dv);
    if (!id.ok) return id;
    const existente = await this.repo.terceroPorIdentificacion(d.tipoIdentificacion, id.value.numero);
    if (existente?.proveedorId) {
      return err(domainError('DUPLICADO', `${existente.razonSocial} ya está registrado como proveedor`, { proveedorId: existente.proveedorId }));
    }
    const { tipoIdentificacion, dv: _dv, numeroIdentificacion: _n, plazoDias, tiempoEntregaDias, descuentoPactadoPct, prontoPagoPct, prontoPagoDias, ...contacto } = d;
    const tercero = { tipoIdentificacion, numeroIdentificacion: id.value.numero, dv: id.value.dv, ...contacto };
    const r = await this.repo.crear({
      terceroId: existente?.id ?? null,
      tercero,
      condiciones: { plazoDias, tiempoEntregaDias, descuentoPactadoPct, prontoPagoPct, prontoPagoDias },
      creadoPorId: s.usuarioId,
    });
    const identificacion = formatoNit(id.value.numero, id.value.dv);
    await this.auditoria.registrar({
      modulo: 'COMPRAS',
      accion: 'CREAR_PROVEEDOR',
      entidad: 'proveedor',
      entidadId: r.id,
      documento: identificacion,
      usuarioId: s.usuarioId,
      terminalId: s.terminal?.id ?? null,
      ip,
      valorAnterior: existente ? { terceroExistente: existente.razonSocial } : null,
      valorNuevo: { ...tercero, plazoDias, tiempoEntregaDias, descuentoPactadoPct, prontoPagoPct, prontoPagoDias },
    });
    return ok({ id: r.id, identificacion });
  }

  async editar(s: SesionUsuario, id: string, d: EdicionProveedorValidada, ip: string): AsyncResult<void, DomainError> {
    if (d.estado === 'INACTIVO') {
      const abiertas = await this.repo.ordenesAbiertas(id);
      if (abiertas > 0) {
        return err(domainError('VALIDACION', `El proveedor tiene ${abiertas} orden${abiertas === 1 ? '' : 'es'} de compra por recibir: ciérrelas o anúlelas antes de inactivarlo`));
      }
    }
    const anterior = await this.repo.actualizar(id, d);
    if (!anterior) return err(domainError('NO_ENCONTRADO', 'El proveedor no existe'));
    await this.auditoria.registrar({
      modulo: 'COMPRAS',
      accion: 'EDITAR_PROVEEDOR',
      entidad: 'proveedor',
      entidadId: id,
      usuarioId: s.usuarioId,
      terminalId: s.terminal?.id ?? null,
      ip,
      valorAnterior: anterior,
      valorNuevo: { ...d },
    });
    return ok(undefined);
  }

  async listar(f: { q?: string | undefined; estado: 'ACTIVO' | 'INACTIVO' | 'TODOS' }): Promise<ListaProveedores> {
    const filas = await this.repo.listar(f, LIMITE + 1);
    return { elementos: filas.slice(0, LIMITE), hayMas: filas.length > LIMITE };
  }

  async detalle(id: string): AsyncResult<ProveedorDetalle, DomainError> {
    const p = await this.repo.detalle(id);
    return p ? ok(p) : err(domainError('NO_ENCONTRADO', 'El proveedor no existe'));
  }
}