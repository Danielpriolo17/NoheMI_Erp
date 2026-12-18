import { Inject, Injectable } from '@nestjs/common';
import type { EdicionTerminalValidada, ListaSucursales, ListaTerminales, NuevaTerminalValidada } from '@nohemi/contracts';
import { type AsyncResult, type DomainError, domainError, err, ok } from '@nohemi/domain-core';
import { AUDITORIA, type RegistroAuditoria } from '../../auditoria/auditoria.puerto';
import type { SesionUsuario } from '../../identidad/dominio/sesion';
import { advertenciasTerminal, consecutivosDeTerminal, validarCambioSucursal, validarTerminal } from '../dominio/terminal';
import { type DatosTerminal, TERMINALES, type TerminalesRepositorio } from './puertos';

/** RF-04 · Configuración centralizada de cajas, estaciones y periféricos. */
@Injectable()
export class AdministrarTerminales {
  constructor(
    @Inject(TERMINALES) private readonly repo: TerminalesRepositorio,
    @Inject(AUDITORIA) private readonly auditoria: RegistroAuditoria,
  ) {}

  async listar(): Promise<ListaTerminales> {
    const [filas, activos] = await Promise.all([this.repo.listar(), this.repo.consecutivosActivos()]);
    return {
      elementos: filas.map((t) => {
        const numeracion = consecutivosDeTerminal({ id: t.id, sucursalId: t.sucursal.id }, activos);
        return {
          ...t,
          consecutivos: numeracion.map((c) => ({ id: c.id, tipoDocumento: c.tipoDocumento, prefijo: c.prefijo })),
          advertencias: advertenciasTerminal({ ...t, bodegaDescargaId: t.bodegaDescarga?.id ?? null, activa: t.estado === 'ACTIVO' }, numeracion),
        };
      }),
    };
  }

  async sucursales(): Promise<ListaSucursales> {
    return { elementos: await this.repo.listarSucursales() };
  }

  async crear(sesion: SesionUsuario, d: NuevaTerminalValidada, ip: string): AsyncResult<{ id: string }, DomainError> {
    if (await this.repo.existeCodigo(d.codigo)) return err(domainError('DUPLICADO', `Ya existe una terminal con el código ${d.codigo}`));
    const valida = await this.validar(d);
    if (!valida.ok) return valida;
    const { id } = await this.repo.crear(d.codigo, this.datos(d));
    await this.auditar(sesion, ip, 'CREAR', id, null, { codigo: d.codigo, ...this.datos(d) });
    return ok({ id });
  }

  async editar(sesion: SesionUsuario, id: string, d: EdicionTerminalValidada, ip: string): AsyncResult<void, DomainError> {
    const actual = await this.repo.buscar(id);
    if (!actual) return err(domainError('NO_ENCONTRADO', 'La terminal no existe'));
    const cambio = validarCambioSucursal(actual, d.sucursalId);
    if (!cambio.ok) return cambio;
    const valida = await this.validar(d);
    if (!valida.ok) return valida;
    await this.repo.actualizar(id, { ...this.datos(d), estado: d.estado });
    await this.auditar(sesion, ip, 'EDITAR', id, { codigo: actual.codigo }, { ...this.datos(d), estado: d.estado });
    return ok(undefined);
  }

  private async validar(d: DatosTerminal) {
    return validarTerminal(d, {
      sucursal: await this.repo.buscarSucursal(d.sucursalId),
      bodega: d.bodegaDescargaId ? await this.repo.buscarBodega(d.bodegaDescargaId) : null,
    });
  }

  private datos(d: DatosTerminal): DatosTerminal {
    return {
      nombre: d.nombre,
      tipo: d.tipo,
      sucursalId: d.sucursalId,
      bodegaDescargaId: d.bodegaDescargaId,
      topeEfectivo: d.topeEfectivo,
      inactividadMinutos: d.inactividadMinutos,
      perifericos: d.perifericos,
    };
  }

  private auditar(s: SesionUsuario, ip: string, accion: string, id: string, anterior: Record<string, unknown> | null, nuevo: Record<string, unknown>): Promise<void> {
    return this.auditoria.registrar({
      modulo: 'CONFIGURACION',
      accion,
      entidad: 'terminal',
      entidadId: id,
      usuarioId: s.usuarioId,
      terminalId: s.terminal?.id ?? null,
      ip,
      valorAnterior: anterior,
      valorNuevo: nuevo,
    });
  }
}