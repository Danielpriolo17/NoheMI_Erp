import { Inject, Injectable } from '@nestjs/common';
import type {
  ConteoTrasladoValidado, DecisionInvestigacion, ListaInvestigaciones, ListaTraslados, NuevoTrasladoValidado, ResponsableTransporte, ResumenTraslados,
  TrasladoCreado, TrasladoDetalle, TrasladoRecibido, TrasladoResumen,
} from '@nohemi/contracts';
import { type AsyncResult, type DomainError, domainError, err, ok } from '@nohemi/domain-core';
import { RELOJ, type Reloj } from '../../../comun/tiempo/reloj';
import { ENTORNO, type Entorno } from '../../../config/entorno';
import { AUDITORIA, type RegistroAuditoria } from '../../auditoria/auditoria.puerto';
import { type SesionUsuario, tienePermiso } from '../../identidad/dominio/sesion';
import { fechaContable } from '../dominio/fecha';
import { compararRecepcionTraslado, horasConfirmacion, limiteConfirmacion, validarDespacho, validarReceptor } from '../dominio/traslados';
import { type OperacionTraslado, TRASLADOS, type TrasladosRepositorio } from './puertos';

const LIMITE = 100;
const NO_VISIBLE = domainError('NO_ENCONTRADO', 'El traslado no existe');
const operaSucursal = (s: SesionUsuario, sucursalId: string) => s.sucursales.length === 0 || s.sucursales.includes(sucursalId);
const sucursalesDe = (s: SesionUsuario) => (s.sucursales.length ? s.sucursales : null);

/**
 * RF-10 · Traslados entre bodegas y sucursales: la mercancía sale del origen a la bodega virtual
 * En Tránsito y solo llega al destino cuando allí la cuentan. Lo que no aparece queda en
 * Investigación, a cargo del responsable del transporte, hasta que gerencia lo resuelva.
 */
@Injectable()
export class AdministrarTraslados {
  constructor(
    @Inject(TRASLADOS) private readonly repo: TrasladosRepositorio,
    @Inject(AUDITORIA) private readonly auditoria: RegistroAuditoria,
    @Inject(RELOJ) private readonly reloj: Reloj,
    @Inject(ENTORNO) private readonly entorno: Entorno,
  ) {}

  private operacion(s: SesionUsuario): OperacionTraslado {
    const ahora = this.reloj.ahora();
    return { usuarioId: s.usuarioId, terminalId: s.terminal?.id ?? null, fechaContable: fechaContable(ahora, this.entorno.ZONA_HORARIA), ahora };
  }

  async despachar(s: SesionUsuario, d: NuevoTrasladoValidado, ip: string): AsyncResult<TrasladoCreado, DomainError> {
    const series = d.lineas.flatMap((l) => l.series);
    const ctx = await this.repo.contextoDespacho(d.bodegaOrigenId, d.bodegaDestinoId, d.responsableTransporteId, d.lineas.map((l) => l.productoId), series);
    const { origen, destino } = ctx;
    if (!origen?.activa || origen.esVirtual) return err(domainError('VALIDACION', 'La bodega de origen no existe, está inactiva o es virtual', { campo: 'bodegaOrigenId' }));
    if (!destino?.activa || destino.esVirtual) return err(domainError('VALIDACION', 'La bodega de destino no existe, está inactiva o es virtual', { campo: 'bodegaDestinoId' }));
    if (!operaSucursal(s, origen.sucursalId)) return err(domainError('PROHIBIDO', 'Solo despacha desde bodegas de las sucursales que opera'));
    if (!ctx.responsable?.activo) return err(domainError('VALIDACION', 'El responsable del transporte no existe o está inactivo', { campo: 'responsableTransporteId' }));
    const v = validarDespacho(d.lineas, ctx.productos, ctx.disponibles, ctx.seriesEnOrigen);
    if (!v.ok) return v;

    const op = this.operacion(s);
    const limite = limiteConfirmacion(op.ahora, horasConfirmacion(await this.repo.horasConfirmacion()));
    const r = await this.repo.despachar({
      origen,
      destino,
      responsableId: d.responsableTransporteId,
      transportador: d.transportador,
      vehiculoPlaca: d.vehiculoPlaca,
      lineas: d.lineas,
      limite,
      ...op,
    });
    if (!r.ok) return r;
    await this.auditar(s, ip, 'DESPACHAR_TRASLADO', 'traslado', r.value.id, r.value.numero, null, {
      origen: origen.codigo,
      destino: destino.codigo,
      responsableTransporteId: d.responsableTransporteId,
      transportador: d.transportador,
      vehiculoPlaca: d.vehiculoPlaca,
      lineas: d.lineas.map((l) => ({ productoId: l.productoId, cantidad: l.cantidadBase, series: l.series.length })),
    });
    return ok({ ...r.value, limiteConfirmacion: limite.toISOString() });
  }

  async recibir(s: SesionUsuario, id: string, d: ConteoTrasladoValidado, ip: string): AsyncResult<TrasladoRecibido, DomainError> {
    const t = await this.repo.paraRecibir(id);
    if (!t || !operaSucursal(s, t.destinoSucursalId)) return err(NO_VISIBLE);
    if (t.estado !== 'EN_TRANSITO') return err(domainError('TRANSICION_INVALIDA', `El traslado ${t.numero} ya no está en tránsito`));
    const sod = validarReceptor(s.usuarioId, t);
    if (!sod.ok) return sod;
    const c = compararRecepcionTraslado(t.lineas, d.lineas);
    if (!c.ok) return c;
    const r = await this.repo.recibir(id, c.value, this.operacion(s));
    if (!r.ok) return r;
    const conDiferencia = c.value.faltantes.length > 0;
    await this.auditar(s, ip, 'RECIBIR_TRASLADO', 'traslado', id, t.numero, { estado: t.estado }, {
      estado: conDiferencia ? 'RECIBIDO_CON_DIFERENCIA' : 'RECIBIDO',
      conteo: d.lineas.map((l) => ({ productoId: l.productoId, recibida: l.recibidaBase, series: l.series.length })),
      faltantes: c.value.faltantes,
    });
    return ok({ estado: conDiferencia ? 'RECIBIDO_CON_DIFERENCIA' : 'RECIBIDO', productosConFaltante: c.value.faltantes.length });
  }

  /** Devuelve al origen lo que está en tránsito (despacho equivocado o cancelado). */
  async anular(s: SesionUsuario, id: string, motivo: string, ip: string): AsyncResult<void, DomainError> {
    const t = await this.repo.paraRecibir(id);
    if (!t || !(operaSucursal(s, t.origenSucursalId) || operaSucursal(s, t.destinoSucursalId))) return err(NO_VISIBLE);
    if (t.estado !== 'EN_TRANSITO') return err(domainError('TRANSICION_INVALIDA', `El traslado ${t.numero} ya no está en tránsito: no se puede anular`));
    const r = await this.repo.anular(id, motivo, this.operacion(s));
    if (!r.ok) return r;
    await this.auditar(s, ip, 'ANULAR_TRASLADO', 'traslado', id, t.numero, { estado: t.estado }, { estado: 'ANULADO', motivo });
    return ok(undefined);
  }

  async resolver(s: SesionUsuario, cuentaId: string, decision: DecisionInvestigacion, resolucion: string, ip: string): AsyncResult<void, DomainError> {
    const c = await this.repo.cuenta(cuentaId);
    if (!c || !operaSucursal(s, c.destinoSucursalId)) return err(domainError('NO_ENCONTRADO', 'La cuenta de investigación no existe'));
    if (c.estado !== 'PENDIENTE') return err(domainError('TRANSICION_INVALIDA', 'La cuenta de investigación ya fue resuelta'));
    if (c.responsableId === s.usuarioId) return err(domainError('SOD', 'El responsable del transporte no puede resolver su propio faltante'));
    const r = await this.repo.resolver(cuentaId, decision, resolucion, this.operacion(s));
    if (!r.ok) return r;
    await this.auditar(s, ip, 'RESOLVER_INVESTIGACION', 'cuenta_investigacion', cuentaId, c.trasladoNumero, { estado: c.estado }, {
      estado: decision === 'ENCONTRADO' ? 'RECHAZADO' : 'APROBADO',
      decision,
      resolucion,
    });
    return ok(undefined);
  }

  async listar(s: SesionUsuario, f: { q?: string | undefined; estado?: TrasladoResumen['estado'] | 'VENCIDOS' | undefined; bodegaId?: string | undefined }): Promise<ListaTraslados> {
    const filas = await this.repo.listar({ ...f, sucursales: sucursalesDe(s) }, this.reloj.ahora(), LIMITE + 1);
    return { elementos: filas.slice(0, LIMITE), hayMas: filas.length > LIMITE };
  }

  async detalle(s: SesionUsuario, id: string): AsyncResult<TrasladoDetalle, DomainError> {
    const d = await this.repo.detalle(id, this.reloj.ahora());
    if (!d || !(operaSucursal(s, d.origenSucursalId) || operaSucursal(s, d.destinoSucursalId))) return err(NO_VISIBLE);
    const { origenSucursalId: _o, destinoSucursalId: _d, ...resto } = d;
    // Conteo ciego (CB-07): quien puede recibir no ve lo enviado mientras está en tránsito
    const ciega =
      d.estado === 'EN_TRANSITO' &&
      s.usuarioId !== d.despachadoPorId &&
      s.permisos['traslados:leer'] === 'PROPIO' &&
      !tienePermiso(s, 'traslados:aprobar');
    if (!ciega) return ok({ ...resto, ciega });
    const { valor: _v, ...visible } = resto;
    return ok({ ...visible, ciega, lineasDetalle: resto.lineasDetalle.map(({ enviadaBase: _e, seriesEnviadas: _se, costoUnitario: _c, ...l }) => l) });
  }

  async investigaciones(s: SesionUsuario, estado: 'PENDIENTE' | 'RESUELTAS' | 'TODAS'): Promise<ListaInvestigaciones> {
    const filas = await this.repo.investigaciones(estado, sucursalesDe(s), LIMITE + 1);
    return { elementos: filas.slice(0, LIMITE), hayMas: filas.length > LIMITE };
  }

  resumen(s: SesionUsuario): Promise<ResumenTraslados> {
    return this.repo.resumen(sucursalesDe(s), this.reloj.ahora());
  }

  responsables(q: string | undefined): Promise<ResponsableTransporte[]> {
    return this.repo.responsables(q);
  }

  private auditar(s: SesionUsuario, ip: string, accion: string, entidad: string, id: string, numero: string, anterior: Record<string, unknown> | null, nuevo: Record<string, unknown>) {
    return this.auditoria.registrar({
      modulo: 'INVENTARIO',
      accion,
      entidad,
      entidadId: id,
      documento: numero,
      usuarioId: s.usuarioId,
      terminalId: s.terminal?.id ?? null,
      ip,
      valorAnterior: anterior,
      valorNuevo: nuevo,
    });
  }
}