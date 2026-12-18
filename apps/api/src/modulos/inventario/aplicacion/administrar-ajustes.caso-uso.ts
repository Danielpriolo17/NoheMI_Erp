import { Inject, Injectable } from '@nestjs/common';
import type {
  AjusteDetalle, AprobacionAjuste, FiltroAjustes, IdAjusteCreado, ListaAjustes, NuevoAjusteValidado,
} from '@nohemi/contracts';
import { type AsyncResult, type DomainError, costoUnitario, dec, domainError, err, ok } from '@nohemi/domain-core';
import { ENTORNO, type Entorno } from '../../../config/entorno';
import { RELOJ, type Reloj } from '../../../comun/tiempo/reloj';
import { AUDITORIA, type RegistroAuditoria } from '../../auditoria/auditoria.puerto';
import { type SesionUsuario, tieneCapacidad, tienePermiso } from '../../identidad/dominio/sesion';
import { type LineaPropuesta, costosDeAprobacion, estadoSerieTrasAjuste, tipoKardexAjuste, validarPropuesta } from '../dominio/ajustes';
import { fechaContable } from '../dominio/fecha';
import { AJUSTES, type AjustesRepositorio, CONSULTAS_INVENTARIO, type ConsultasInventario } from './puertos';

const NO_VISIBLE = domainError('NO_ENCONTRADO', 'El ajuste no existe');

/** El usuario opera solo las sucursales que tiene asignadas (sin asignación: todas). */
const operaSucursal = (s: SesionUsuario, sucursalId: string) => s.sucursales.length === 0 || s.sucursales.includes(sucursalId);

/**
 * RF-11 · Ajustes de inventario con motivo tipificado. Quien propone no aprueba (SoD,
 * reforzado por la base de datos); solo la aprobación afecta el Kardex.
 */
@Injectable()
export class AdministrarAjustes {
  constructor(
    @Inject(AJUSTES) private readonly repo: AjustesRepositorio,
    @Inject(CONSULTAS_INVENTARIO) private readonly consultas: ConsultasInventario,
    @Inject(AUDITORIA) private readonly auditoria: RegistroAuditoria,
    @Inject(RELOJ) private readonly reloj: Reloj,
    @Inject(ENTORNO) private readonly entorno: Entorno,
  ) {}

  async proponer(s: SesionUsuario, d: NuevoAjusteValidado, ip: string): AsyncResult<IdAjusteCreado, DomainError> {
    const bodega = await this.consultas.bodega(d.bodegaId);
    if (!bodega) return err(domainError('NO_ENCONTRADO', 'La bodega no existe o está inactiva'));
    if (bodega.esVirtual) return err(domainError('VALIDACION', 'Las bodegas virtuales (en tránsito) solo se mueven con traslados'));
    if (!operaSucursal(s, bodega.sucursalId)) return err(domainError('PROHIBIDO', 'No opera la sucursal de esa bodega'));
    if (d.lineas.some((l) => l.costoUnitario !== null) && !tieneCapacidad(s, 'campo:ver_costos')) {
      return err(domainError('PROHIBIDO', 'Su rol no registra costos: los asigna quien aprueba el ajuste'));
    }

    const ctx = await this.repo.contexto(
      d.bodegaId,
      d.lineas.map((l) => l.productoId),
      d.lineas.flatMap((l) => l.series.map((numero) => ({ productoId: l.productoId, numero }))),
    );
    // RF-06 · Lo contado en una presentación se lleva a la unidad base (10 ROLLO → 1.000 M)
    const lineas: LineaPropuesta[] = [];
    for (const [i, l] of d.lineas.entries()) {
      const p = ctx.productos.get(l.productoId);
      if (!p) return err(domainError('NO_ENCONTRADO', 'Uno de los productos no existe', { linea: i + 1 }));
      const factor = p.presentaciones.get(l.presentacionId ?? p.presentacionBase);
      if (!factor) return err(domainError('UM_NO_HABILITADA', `La presentación elegida para ${p.sku} no está activa`, { linea: i + 1 }));
      const base = dec(l.cantidad).times(dec(factor));
      if (base.decimalPlaces() > 4) return err(domainError('DECIMALES_NO_PERMITIDOS', `La conversión de ${p.sku} excede 4 decimales`, { linea: i + 1 }));
      lineas.push({
        productoId: l.productoId,
        cantidadBase: (l.sentido === 'SALIDA' ? base.negated() : base).toString(),
        costoUnitario: l.costoUnitario === null ? null : costoUnitario(dec(l.costoUnitario).div(dec(factor))).toString(),
        series: l.series,
      });
    }
    const valido = validarPropuesta(d.motivo, lineas, ctx);
    if (!valido.ok) return valido;

    const r = await this.repo.crear({
      bodegaId: d.bodegaId,
      motivo: d.motivo,
      justificacion: d.justificacion,
      solicitadoPorId: s.usuarioId,
      fechaContable: fechaContable(this.reloj.ahora(), this.entorno.ZONA_HORARIA),
      lineas,
    });
    await this.auditar(s, ip, 'CREAR', r.id, r.numero, null, { bodega: bodega.codigo, motivo: d.motivo, lineas: lineas.length });
    return ok(r);
  }

  /** Con ajustes:leer se ven todos; quien solo propone ve los suyos. */
  private alcance(s: SesionUsuario): { soloDe: string | null } | null {
    if (tienePermiso(s, 'ajustes:leer') || tienePermiso(s, 'ajustes:aprobar')) return { soloDe: null };
    if (tienePermiso(s, 'ajustes:crear')) return { soloDe: s.usuarioId };
    return null;
  }

  async listar(s: SesionUsuario, f: Required<Pick<FiltroAjustes, 'limite' | 'desde'>> & Pick<FiltroAjustes, 'estado' | 'bodegaId'>): AsyncResult<ListaAjustes, DomainError> {
    const alcance = this.alcance(s);
    if (!alcance) return err(domainError('PROHIBIDO', 'No tiene permiso para consultar ajustes'));
    const r = await this.repo.listar({ ...f, limite: f.limite ?? 50, desde: f.desde ?? 0 }, alcance.soloDe);
    return ok({ elementos: r.filas, hayMas: r.hayMas });
  }

  async detalle(s: SesionUsuario, id: string): AsyncResult<AjusteDetalle, DomainError> {
    const alcance = this.alcance(s);
    if (!alcance) return err(domainError('PROHIBIDO', 'No tiene permiso para consultar ajustes'));
    const a = await this.repo.detalle(id);
    if (!a || (alcance.soloDe && a.solicitadoPor.id !== alcance.soloDe)) return err(NO_VISIBLE);
    const { lineas, ...cabecera } = a;
    return ok({
      ...cabecera,
      lineas: lineas.length,
      valorTotal: lineas.some((l) => l.costoUnitario === null)
        ? null
        : lineas.reduce((t, l) => t.plus(dec(l.cantidadBase).times(dec(l.costoUnitario as string))), dec(0)).toDecimalPlaces(2).toString(),
      lineasDetalle: lineas.map((l) => ({
        ...l,
        series: [...l.series],
        costoTotal: l.costoUnitario === null ? null : dec(l.cantidadBase).abs().times(dec(l.costoUnitario)).toDecimalPlaces(2).toString(),
      })),
    });
  }

  /** Aplica el ajuste al Kardex en una transacción: o entran todas las líneas o ninguna. */
  async aprobar(s: SesionUsuario, id: string, d: Required<AprobacionAjuste>, ip: string): AsyncResult<void, DomainError> {
    const a = await this.repo.cabecera(id);
    if (!a) return err(NO_VISIBLE);
    if (a.estado !== 'PENDIENTE') return err(domainError('TRANSICION_INVALIDA', `El ajuste ${a.numero} ya fue decidido`));
    if (a.solicitadoPorId === s.usuarioId) return err(domainError('SOD', 'Quien propone un ajuste no lo aprueba'));
    if (!operaSucursal(s, a.sucursalId)) return err(domainError('PROHIBIDO', 'No opera la sucursal de esa bodega'));
    if (d.costos.length > 0 && !tieneCapacidad(s, 'campo:ver_costos')) return err(domainError('PROHIBIDO', 'Su rol no asigna costos'));
    const ajenos = d.costos.filter((c) => !a.lineas.some((l) => l.productoId === c.productoId && dec(l.cantidadBase).gt(0)));
    if (ajenos.length) return err(domainError('VALIDACION', 'Solo se asigna costo a productos que entran con este ajuste'));

    const costos = costosDeAprobacion(a.motivo, a.lineas, new Map(d.costos.map((c) => [c.productoId, c.costoUnitario])));
    if (!costos.ok) return costos;

    const lineas = a.lineas.map((l) => {
      const naturaleza = dec(l.cantidadBase).gt(0) ? ('ENTRADA' as const) : ('SALIDA' as const);
      const costo = costos.value.get(l.productoId);
      return {
        lineaId: l.id,
        movimiento: {
          productoId: l.productoId,
          bodegaId: a.bodegaId,
          tipo: tipoKardexAjuste(a.motivo, naturaleza),
          naturaleza,
          cantidad: dec(l.cantidadBase).abs().toString(),
          ...(costo === undefined ? {} : { costoUnitario: costo }),
        },
      };
    });
    const series = a.lineas.flatMap((l) => {
      const entra = dec(l.cantidadBase).gt(0);
      return l.series.map((numero) => ({ productoId: l.productoId, numero, estadoNuevo: estadoSerieTrasAjuste(entra), bodegaId: entra ? a.bodegaId : null }));
    });
    const ahora = this.reloj.ahora();
    const r = await this.repo.aprobar(
      id,
      s.usuarioId,
      { tipo: 'AJUSTE', id, numero: a.numero, usuarioId: s.usuarioId, terminalId: s.terminal?.id ?? null, fechaContable: fechaContable(ahora, this.entorno.ZONA_HORARIA) },
      ahora,
      lineas,
      series,
    );
    if (!r.ok) return r;
    await this.auditar(s, ip, 'APROBAR', id, a.numero, { estado: 'PENDIENTE' }, { estado: 'APROBADO', costos: Object.fromEntries(costos.value) });
    return ok(undefined);
  }

  async rechazar(s: SesionUsuario, id: string, motivo: string, ip: string): AsyncResult<void, DomainError> {
    const a = await this.repo.cabecera(id);
    if (!a) return err(NO_VISIBLE);
    if (a.solicitadoPorId === s.usuarioId) return err(domainError('SOD', 'Quien propone un ajuste no lo rechaza: puede anularlo'));
    if (!operaSucursal(s, a.sucursalId)) return err(domainError('PROHIBIDO', 'No opera la sucursal de esa bodega'));
    if (!(await this.repo.cerrar(id, 'RECHAZADO', s.usuarioId))) return err(domainError('TRANSICION_INVALIDA', `El ajuste ${a.numero} ya fue decidido`));
    await this.auditar(s, ip, 'RECHAZAR', id, a.numero, { estado: 'PENDIENTE' }, { estado: 'RECHAZADO', motivo });
    return ok(undefined);
  }

  /** Quien propuso puede retirar su propuesta mientras esté pendiente. */
  async anular(s: SesionUsuario, id: string, ip: string): AsyncResult<void, DomainError> {
    const a = await this.repo.cabecera(id);
    if (!a || a.solicitadoPorId !== s.usuarioId) return err(NO_VISIBLE);
    if (!(await this.repo.cerrar(id, 'ANULADO', s.usuarioId))) return err(domainError('TRANSICION_INVALIDA', `El ajuste ${a.numero} ya fue decidido`));
    await this.auditar(s, ip, 'ANULAR', id, a.numero, { estado: 'PENDIENTE' }, { estado: 'ANULADO' });
    return ok(undefined);
  }

  private auditar(s: SesionUsuario, ip: string, accion: string, id: string, documento: string, anterior: Record<string, unknown> | null, nuevo: Record<string, unknown> | null) {
    return this.auditoria.registrar({
      modulo: 'INVENTARIO',
      accion,
      entidad: 'ajuste_inventario',
      entidadId: id,
      documento,
      usuarioId: s.usuarioId,
      terminalId: s.terminal?.id ?? null,
      ip,
      valorAnterior: anterior,
      valorNuevo: nuevo,
    });
  }
}