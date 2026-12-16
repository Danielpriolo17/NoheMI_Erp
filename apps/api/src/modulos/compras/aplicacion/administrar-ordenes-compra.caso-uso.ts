import { Inject, Injectable } from '@nestjs/common';
import type { DatosOrdenCompraValidados, IdOcCreada, LineaSugerida, ListaOrdenesCompra, OcDetalle, OcResumen } from '@nohemi/contracts';
import { type AsyncResult, type DomainError, type Result, domainError, err, ok } from '@nohemi/domain-core';
import { RELOJ, type Reloj } from '../../../comun/tiempo/reloj';
import { ENTORNO, type Entorno } from '../../../config/entorno';
import { AUDITORIA, type RegistroAuditoria } from '../../auditoria/auditoria.puerto';
import { type SesionUsuario, tienePermiso } from '../../identidad/dominio/sesion';
import { fechaContable } from '../../inventario/dominio/fecha';
import {
  ESTADOS_ABIERTOS, type EstadoOc, cantidadBase, totalesOrden, validarAnulacion, validarAprobacion, validarCierre, validarEdicion,
} from '../dominio/orden-compra';
import { type CabeceraOc, type FilaOcResumen, type LineaOcPersistible, ORDENES_COMPRA, type OcPersistible, type OrdenesCompraRepositorio } from './puertos';

const LIMITE = 100;
const NO_VISIBLE = domainError('NO_ENCONTRADO', 'La orden de compra no existe');

const operaSucursal = (s: SesionUsuario, sucursalId: string) => s.sucursales.length === 0 || s.sucursales.includes(sucursalId);

/**
 * Vista ciega (RBAC "L* (Ciega)" del bodeguero, CB-07 barrera 1): solo ve las OC por recibir de
 * sus sucursales y sus ítems, sin cantidades pedidas ni costos, para contar sin sesgo.
 */
export const esVistaCiega = (s: SesionUsuario): boolean =>
  s.permisos['compras:leer'] === 'PROPIO' && !['compras:crear', 'compras:editar', 'compras:aprobar'].some((p) => tienePermiso(s, p));

const sumarDias = (fecha: string, dias: number): string => {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
};

/** RF-08 · Órdenes de compra: borrador → aprobación por otro gerente → recepción ciega (Hito 2.3-B). */
@Injectable()
export class AdministrarOrdenesCompra {
  constructor(
    @Inject(ORDENES_COMPRA) private readonly repo: OrdenesCompraRepositorio,
    @Inject(AUDITORIA) private readonly auditoria: RegistroAuditoria,
    @Inject(RELOJ) private readonly reloj: Reloj,
    @Inject(ENTORNO) private readonly entorno: Entorno,
  ) {}

  /** Valida proveedor, bodega y líneas, y arma la OC con sus totales. */
  private async preparar(s: SesionUsuario, d: DatosOrdenCompraValidados): AsyncResult<OcPersistible, DomainError> {
    const ctx = await this.repo.contexto(d.proveedorId, d.bodegaId, d.lineas.map((l) => l.productoId));
    if (!ctx.proveedor) return err(domainError('NO_ENCONTRADO', 'El proveedor no existe', { campo: 'proveedorId' }));
    if (ctx.proveedor.estado !== 'ACTIVO') return err(domainError('VALIDACION', 'El proveedor está inactivo', { campo: 'proveedorId' }));
    if (!ctx.bodega?.activa) return err(domainError('NO_ENCONTRADO', 'La bodega no existe o está inactiva', { campo: 'bodegaId' }));
    if (ctx.bodega.esVirtual || !ctx.bodega.permiteRecepcion) {
      return err(domainError('VALIDACION', `La bodega ${ctx.bodega.codigo} no está habilitada para recibir compras`, { campo: 'bodegaId' }));
    }
    if (!operaSucursal(s, ctx.bodega.sucursalId)) return err(domainError('PROHIBIDO', 'No opera la sucursal de esa bodega'));

    const fecha = fechaContable(this.reloj.ahora(), this.entorno.ZONA_HORARIA);
    const fechaEsperada = d.fechaEsperada ?? (ctx.proveedor.tiempoEntregaDias > 0 ? sumarDias(fecha, ctx.proveedor.tiempoEntregaDias) : null);
    if (fechaEsperada !== null && fechaEsperada < fecha) {
      return err(domainError('VALIDACION', 'La fecha esperada de entrega no puede ser anterior a hoy', { campo: 'fechaEsperada' }));
    }

    const lineas: LineaOcPersistible[] = [];
    const calculo = [];
    for (const [i, l] of d.lineas.entries()) {
      const linea = { linea: i + 1 };
      const p = ctx.productos.get(l.productoId);
      if (!p) return err(domainError('NO_ENCONTRADO', `El producto de la línea ${i + 1} no existe`, linea));
      if (p.esKit) return err(domainError('VALIDACION', `${p.sku} es un kit: se compran sus componentes`, linea));
      if (p.estado !== 'ACTIVO') return err(domainError('SKU_BLOQUEADO', `${p.sku} no está activo para compras`, linea));
      const pres = p.presentaciones.get(l.presentacionId);
      if (!pres?.activa || !pres.esCompra) return err(domainError('UM_NO_HABILITADA', `El empaque elegido para ${p.sku} no está habilitado para compras`, linea));
      const base = cantidadBase(l.cantidad, pres.factor, p.decimales);
      if (!base.ok) return err(domainError(base.error.codigo, `${p.sku}: ${base.error.mensaje}`, linea));
      lineas.push({
        productoId: l.productoId,
        presentacionId: l.presentacionId,
        cantidad: l.cantidad,
        cantidadBase: base.value,
        costoUnitario: l.costoUnitario,
        descuentoPct: l.descuentoPct,
        impuestoId: p.impuesto?.id ?? null,
      });
      calculo.push({ cantidad: l.cantidad, costoUnitario: l.costoUnitario, descuentoPct: l.descuentoPct, tarifaPct: p.impuesto?.tarifaPct ?? null });
    }
    const t = totalesOrden(calculo);
    return ok({
      proveedorId: d.proveedorId,
      bodegaId: d.bodegaId,
      sucursalId: ctx.bodega.sucursalId,
      fecha,
      fechaEsperada,
      observaciones: d.observaciones,
      subtotal: t.subtotal.toString(),
      impuestos: t.impuestos.toString(),
      total: t.total.toString(),
      elaboradaPorId: s.usuarioId,
      lineas,
    });
  }

  async crear(s: SesionUsuario, d: DatosOrdenCompraValidados, ip: string): AsyncResult<IdOcCreada, DomainError> {
    const oc = await this.preparar(s, d);
    if (!oc.ok) return oc;
    const r = await this.repo.crear(oc.value);
    await this.auditar(s, ip, 'CREAR', r.id, r.numero, null, this.resumenAuditoria(oc.value));
    return ok(r);
  }

  /**
   * Solo en borrador. Quien edita pasa a ser quien elaboró la OC: así nadie aprueba una orden
   * cuyo contenido definió él mismo (SoD).
   */
  async editar(s: SesionUsuario, id: string, d: DatosOrdenCompraValidados, ip: string): AsyncResult<void, DomainError> {
    const c = await this.visible(s, id);
    if (!c.ok) return c;
    const estado = validarEdicion(c.value.estado);
    if (!estado.ok) return estado;
    const oc = await this.preparar(s, d);
    if (!oc.ok) return oc;
    const r = await this.repo.reemplazar(id, oc.value);
    if (!r.ok) return r;
    await this.auditar(s, ip, 'EDITAR', id, c.value.numero, { elaboradaPor: c.value.creadaPorId }, this.resumenAuditoria(oc.value));
    return ok(undefined);
  }

  async aprobar(s: SesionUsuario, id: string, ip: string): AsyncResult<void, DomainError> {
    const c = await this.visible(s, id);
    if (!c.ok) return c;
    const v = validarAprobacion(c.value.estado, c.value.creadaPorId, s.usuarioId);
    if (!v.ok) return v;
    const r = await this.repo.aprobar(id, s.usuarioId, this.reloj.ahora());
    if (!r.ok) return r;
    await this.auditar(s, ip, 'APROBAR', id, c.value.numero, { estado: c.value.estado }, { estado: 'APROBADA' });
    return ok(undefined);
  }

  async anular(s: SesionUsuario, id: string, motivo: string, ip: string): AsyncResult<void, DomainError> {
    const c = await this.visible(s, id);
    if (!c.ok) return c;
    const v = validarAnulacion(c.value.estado, c.value.recepciones);
    if (!v.ok) return v;
    return this.terminar(s, c.value, 'ANULADA', `Anulada: ${motivo}`, ip);
  }

  async cerrar(s: SesionUsuario, id: string, motivo: string, ip: string): AsyncResult<void, DomainError> {
    const c = await this.visible(s, id);
    if (!c.ok) return c;
    const v = validarCierre(c.value.estado);
    if (!v.ok) return v;
    return this.terminar(s, c.value, 'CERRADA', `Saldo cerrado: ${motivo}`, ip);
  }

  private async terminar(s: SesionUsuario, c: CabeceraOc, estado: 'ANULADA' | 'CERRADA', nota: string, ip: string): AsyncResult<void, DomainError> {
    const observaciones = c.observaciones ? `${c.observaciones}\n${nota}` : nota;
    const r = await this.repo.cambiarEstado(c.id, estado, observaciones);
    if (!r.ok) return r;
    await this.auditar(s, ip, estado === 'ANULADA' ? 'ANULAR' : 'CERRAR', c.id, c.numero, { estado: c.estado }, { estado, motivo: nota });
    return ok(undefined);
  }

  async listar(
    s: SesionUsuario,
    f: { q?: string | undefined; estado?: EstadoOc | 'PENDIENTES' | undefined; proveedorId?: string | undefined; bodegaId?: string | undefined },
  ): Promise<ListaOrdenesCompra> {
    const ciega = esVistaCiega(s);
    const pedidos: readonly EstadoOc[] | undefined = f.estado === 'PENDIENTES' ? ESTADOS_ABIERTOS : f.estado ? [f.estado] : undefined;
    // La vista ciega solo conoce OC por recibir
    const estados = ciega ? (pedidos ?? ESTADOS_ABIERTOS).filter((e) => ESTADOS_ABIERTOS.includes(e)) : pedidos;
    if (estados?.length === 0) return { elementos: [], hayMas: false, ciega };
    const filas = await this.repo.listar(
      { q: f.q, estados, proveedorId: f.proveedorId, bodegaId: f.bodegaId, sucursales: s.sucursales.length ? s.sucursales : null },
      LIMITE + 1,
    );
    return { elementos: filas.slice(0, LIMITE).map((x) => this.resumen(x, ciega)), hayMas: filas.length > LIMITE, ciega };
  }

  async detalle(s: SesionUsuario, id: string): AsyncResult<OcDetalle, DomainError> {
    const d = await this.repo.detalle(id);
    if (!d || !operaSucursal(s, d.sucursalId)) return err(NO_VISIBLE);
    const ciega = esVistaCiega(s);
    const { sucursalId: _s, ...resto } = d;
    if (!ciega) return ok({ ...resto, ciega });
    if (!ESTADOS_ABIERTOS.includes(d.estado)) return err(NO_VISIBLE);
    const { total: _t, subtotal: _st, impuestos: _i, avancePct: _a, ...visible } = resto;
    return ok({
      ...visible,
      ciega,
      lineasDetalle: resto.lineasDetalle.map(({ producto, presentacion, id: idLinea }) => ({ id: idLinea, producto, presentacion })),
    });
  }

  async lineasSugeridas(proveedorId: string | undefined, productoIds: readonly string[]): Promise<LineaSugerida[]> {
    return this.repo.lineasSugeridas(proveedorId ?? null, productoIds);
  }

  private resumen(f: FilaOcResumen, ciega: boolean): OcResumen {
    const { sucursalId: _s, avancePct, total, ...base } = f;
    return ciega ? base : { ...base, avancePct, total };
  }

  private async visible(s: SesionUsuario, id: string): Promise<Result<CabeceraOc, DomainError>> {
    const c = await this.repo.cabecera(id);
    return c && operaSucursal(s, c.sucursalId) ? ok(c) : err(NO_VISIBLE);
  }

  private resumenAuditoria(oc: OcPersistible): Record<string, unknown> {
    return {
      proveedorId: oc.proveedorId,
      bodegaId: oc.bodegaId,
      fechaEsperada: oc.fechaEsperada,
      total: oc.total,
      lineas: oc.lineas.map((l) => ({ productoId: l.productoId, cantidad: l.cantidad, costoUnitario: l.costoUnitario, descuentoPct: l.descuentoPct })),
    };
  }

  private auditar(s: SesionUsuario, ip: string, accion: string, id: string, numero: string, anterior: Record<string, unknown> | null, nuevo: Record<string, unknown>) {
    return this.auditoria.registrar({
      modulo: 'COMPRAS',
      accion,
      entidad: 'orden_compra',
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