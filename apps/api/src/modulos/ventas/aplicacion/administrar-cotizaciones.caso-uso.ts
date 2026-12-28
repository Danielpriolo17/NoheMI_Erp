import { Inject, Injectable } from '@nestjs/common';
import {
  type CotizacionDetalle, type DatosCotizacionValidados, type EmisionCotizacionValidada, type EnvioCotizacionValidado, type FiltroCotizacionesValidado,
  type IdCreado, type LineaLiquidada, type ListaCotizaciones, type OpcionesCotizacion, contextoDescuentosCotizacion,
} from '@nohemi/contracts';
import { type AsyncResult, type DomainError, dec, domainError, err, formatoNit, ok } from '@nohemi/domain-core';
import { RELOJ, type Reloj } from '../../../comun/tiempo/reloj';
import { ENTORNO, type Entorno } from '../../../config/entorno';
import { ConsumirAprobacion } from '../../autorizacion/aplicacion/consumir-aprobacion';
import { AUDITORIA, type RegistroAuditoria } from '../../auditoria/auditoria.puerto';
import { fechaLocal } from '../../fiscal/dominio/numeracion';
import type { SesionUsuario } from '../../identidad/dominio/sesion';
import { evaluarCredito } from '../dominio/clientes';
import { conIva, estadoVista, parametroEntero, permisosCotizacion, sumarDias, totalesCotizacion, validarReserva, veTodas } from '../dominio/cotizaciones';
import { descuentoLibre } from '../dominio/precios';
import { LiquidarPrecios } from './liquidar-precios.caso-uso';
import { CLIENTES, type ClientesRepositorio, PRECIOS, type PreciosRepositorio } from './puertos';
import { type BodegaSede, COTIZACIONES, type CotizacionRef, type CotizacionesRepositorio, type LineaCotizacionGuardar, type ReservaLinea } from './puertos-cotizaciones';

const POR_PAGINA = 50;
const NO_EXISTE = domainError('NO_ENCONTRADO', 'La cotización no existe');

/** Vigencia, reserva máxima y horas del ticket de preventa (parámetros del sistema). */
export const leerParametros = (p: { vigenciaDias: unknown; reservaHorasMax: unknown; vigenciaPreventaHoras: unknown }) => ({
  vigenciaDias: parametroEntero(p.vigenciaDias, 15, 1, 90),
  reservaHorasMax: parametroEntero(p.reservaHorasMax, 48, 0, 720),
  vigenciaPreventaHoras: parametroEntero(p.vigenciaPreventaHoras, 12, 1, 72),
});

/** Bodega de una línea: la elegida o la predeterminada de la sede. */
export const bodegaDe = (bodegaId: string | null, bodegas: readonly BodegaSede[]): string | null => bodegaId ?? bodegas.find((b) => b.predeterminada)?.id ?? null;

/**
 * RF-13 · Cotizaciones formales: se arman en borrador con la misma liquidación del POS (lista del
 * cliente, volumen, descuento manual con piso de margen), se emiten con vigencia y, si se pide,
 * con reserva temporal del inventario. No descuentan existencias. Todo queda en la bitácora.
 */
@Injectable()
export class AdministrarCotizaciones {
  constructor(
    @Inject(COTIZACIONES) private readonly repo: CotizacionesRepositorio,
    @Inject(CLIENTES) private readonly clientes: ClientesRepositorio,
    @Inject(PRECIOS) private readonly precios: PreciosRepositorio,
    private readonly liquidador: LiquidarPrecios,
    private readonly aprobaciones: ConsumirAprobacion,
    @Inject(AUDITORIA) private readonly auditoria: RegistroAuditoria,
    @Inject(RELOJ) private readonly reloj: Reloj,
    @Inject(ENTORNO) private readonly entorno: Entorno,
  ) {}

  private hoy(): string {
    return fechaLocal(this.reloj.ahora(), this.entorno.ZONA_HORARIA);
  }

  private auditar(s: SesionUsuario, ip: string, accion: string, ref: { id: string; numero: string }, anterior: Record<string, unknown> | null, nuevo: Record<string, unknown> | null) {
    return this.auditoria.registrar({
      modulo: 'VENTAS',
      accion,
      entidad: 'cotizacion',
      entidadId: ref.id,
      documento: ref.numero,
      usuarioId: s.usuarioId,
      terminalId: s.terminal?.id ?? null,
      ip,
      valorAnterior: anterior,
      valorNuevo: nuevo,
    });
  }

  private operaSucursal = (s: SesionUsuario, sucursalId: string) => s.sucursales.length === 0 || s.sucursales.includes(sucursalId);

  /** La cotización existe y la sesión puede verla (las propias con alcance PROPIO, de sus sedes). */
  async visible(s: SesionUsuario, id: string): AsyncResult<CotizacionRef, DomainError> {
    const c = await this.repo.referencia(id);
    if (!c || !this.operaSucursal(s, c.sucursalId) || (!veTodas(s) && c.vendedorId !== s.usuarioId)) return err(NO_EXISTE);
    return ok(c);
  }

  private permisos(s: SesionUsuario, c: CotizacionRef) {
    return permisosCotizacion(s, { vendedorId: c.vendedorId, estado: estadoVista(c.estado, c.vigenteHasta, this.hoy()) });
  }

  async opciones(s: SesionUsuario): Promise<OpcionesCotizacion> {
    const [parametros, sucursales, vendedores, libre] = await Promise.all([
      this.repo.parametros().then(leerParametros),
      this.repo.sedes(s.sucursales.length ? s.sucursales : null),
      veTodas(s) ? this.repo.vendedores() : Promise.resolve([]),
      this.precios.descuentoLibre().then(descuentoLibre),
    ]);
    return { sucursales, vigenciaDias: parametros.vigenciaDias, reservaHorasMax: parametros.reservaHorasMax, descuentoLibrePct: libre, vendedores };
  }

  /** Valida cliente, sede, obra y bodegas; liquida las líneas con los precios vigentes. */
  private async preparar(s: SesionUsuario, d: DatosCotizacionValidados): AsyncResult<{ lineas: LineaCotizacionGuardar[]; listaPrecioId: string; liquidadas: LineaLiquidada[] }, DomainError> {
    const cliente = await this.clientes.referencia(d.clienteId);
    if (!cliente) return err(domainError('VALIDACION', 'El cliente no existe', { campo: 'clienteId' }));
    if (!cliente.activo) return err(domainError('VALIDACION', `${cliente.razonSocial} está inactivo: no se le puede cotizar`, { campo: 'clienteId' }));
    if (!this.operaSucursal(s, d.sucursalId)) return err(domainError('VALIDACION', 'No opera en esa sede', { campo: 'sucursalId' }));
    const [sede] = await this.repo.sedes([d.sucursalId]);
    if (!sede) return err(domainError('VALIDACION', 'La sede no existe o está inactiva', { campo: 'sucursalId' }));
    if (d.direccionId && !(await this.repo.obraActivaDe(d.clienteId, d.direccionId))) {
      return err(domainError('VALIDACION', 'La obra no pertenece al cliente o está inactiva', { campo: 'direccionId' }));
    }
    for (const l of d.lineas) {
      if (l.bodegaId && !sede.bodegas.some((b) => b.id === l.bodegaId)) return err(domainError('VALIDACION', 'Una bodega elegida no pertenece a la sede o no despacha ventas'));
    }
    const liq = await this.liquidador.ejecutar({
      listaPrecioId: null,
      clienteId: d.clienteId,
      lineas: d.lineas.map((l) => ({ productoUnidadId: l.productoUnidadId, cantidad: l.cantidad, descuentoManualPct: l.descuentoManualPct })),
    });
    if (!liq.ok) return liq;
    const conError = liq.value.lineas.find((l) => l.error);
    if (conError?.error) return err(domainError(conError.error.codigo, conError.error.mensaje, { sku: conError.sku }));
    const lineas = liq.value.lineas.map((l, i) => ({
      orden: i + 1,
      productoId: l.productoId,
      productoUnidadId: l.productoUnidadId,
      bodegaId: d.lineas[i]?.bodegaId ?? null,
      cantidad: dec(l.cantidad).toString(),
      cantidadBase: l.cantidadBase,
      // Sin error de liquidación siempre hay precio de lista (el de la lista o el de mostrador)
      precioLista: l.precioLista ?? '0',
      descuentoVolumenPct: l.descuentoVolumenPct,
      descuentoManualPct: l.descuentoManualPct,
      precioUnitario: l.precioUnitario,
      ivaPct: l.ivaPct,
      subtotal: l.subtotal,
      iva: l.iva,
      total: l.total,
    }));
    return ok({ lineas, listaPrecioId: liq.value.lista.id, liquidadas: liq.value.lineas });
  }

  private cabecera(d: DatosCotizacionValidados, listaPrecioId: string, lineas: readonly LineaCotizacionGuardar[]) {
    const t = totalesCotizacion(lineas, d.valorFlete);
    return {
      clienteId: d.clienteId,
      direccionId: d.direccionId,
      sucursalId: d.sucursalId,
      listaPrecioId,
      vigenciaDias: d.vigenciaDias,
      vigenteHasta: sumarDias(this.hoy(), d.vigenciaDias),
      condiciones: d.condiciones,
      observaciones: d.observaciones,
      valorFlete: t.valorFlete,
      subtotal: t.subtotal,
      impuestos: t.impuestos,
      total: t.total,
    };
  }

  async crear(s: SesionUsuario, d: DatosCotizacionValidados, ip: string): AsyncResult<IdCreado & { numero: string }, DomainError> {
    const p = await this.preparar(s, d);
    if (!p.ok) return p;
    const cab = this.cabecera(d, p.value.listaPrecioId, p.value.lineas);
    const r = await this.repo.crear(cab, p.value.lineas, s.usuarioId);
    await this.auditar(s, ip, 'CREAR_COTIZACION', r, null, { clienteId: d.clienteId, total: cab.total, lineas: p.value.lineas.length });
    return ok(r);
  }

  async editar(s: SesionUsuario, id: string, d: DatosCotizacionValidados, ip: string): AsyncResult<void, DomainError> {
    const c = await this.visible(s, id);
    if (!c.ok) return c;
    if (!this.permisos(s, c.value).editar) return err(domainError('TRANSICION_INVALIDA', 'Solo se edita una cotización en borrador, y solo la suya'));
    const p = await this.preparar(s, d);
    if (!p.ok) return p;
    const cab = this.cabecera(d, p.value.listaPrecioId, p.value.lineas);
    const r = await this.repo.actualizarBorrador(id, cab, p.value.lineas);
    if (!r.ok) return r;
    await this.auditar(s, ip, 'EDITAR_COTIZACION', c.value, { lineas: c.value.lineas.length }, { total: cab.total, lineas: p.value.lineas.length });
    return ok(undefined);
  }

  /**
   * Emite con los precios vigentes de hoy. Un descuento manual por encima del libre exige la
   * autorización de un supervisor atada a esos descuentos exactos. La reserva temporal mueve el
   * inventario de disponible a reservado (los kits no se reservan: se arman al facturar).
   */
  async emitir(s: SesionUsuario, id: string, e: EmisionCotizacionValidada, ip: string): AsyncResult<{ vigenteHasta: string; reservaHasta: string | null }, DomainError> {
    const c = await this.visible(s, id);
    if (!c.ok) return c;
    const cot = c.value;
    if (!this.permisos(s, cot).emitir) return err(domainError('TRANSICION_INVALIDA', 'Solo se emite una cotización en borrador, y solo la suya'));
    const parametros = leerParametros(await this.repo.parametros());
    const horas = validarReserva(e.reservaHoras, parametros.reservaHorasMax);
    if (!horas.ok) return horas;

    const datos: DatosCotizacionValidados = {
      clienteId: cot.clienteId,
      direccionId: cot.direccionId,
      sucursalId: cot.sucursalId,
      vigenciaDias: cot.vigenciaDias,
      valorFlete: cot.valorFlete,
      condiciones: cot.condiciones,
      observaciones: cot.observaciones,
      lineas: cot.lineas.map((l) => ({ productoUnidadId: l.productoUnidadId, cantidad: l.cantidad, descuentoManualPct: l.descuentoManualPct, bodegaId: l.bodegaId })),
    };
    const p = await this.preparar(s, datos);
    if (!p.ok) return p;

    if (p.value.liquidadas.some((l) => l.requiereAutorizacion)) {
      if (!e.aprobacionId) {
        return err(domainError('REQUIERE_APROBACION', 'Hay descuentos por encima del libre: un supervisor debe autorizarlos', { accion: 'venta:descuento_extra', recursoId: id }));
      }
      const a = await this.aprobaciones.ejecutar({
        aprobacionId: e.aprobacionId,
        solicitanteId: s.usuarioId,
        accion: 'venta:descuento_extra',
        recursoId: id,
        contexto: contextoDescuentosCotizacion(id, cot.lineas),
      });
      if (!a.ok) return a;
    }

    const [sede] = await this.repo.sedes([cot.sucursalId]);
    const reservas: ReservaLinea[] = [];
    if (horas.value > 0) {
      for (const l of cot.lineas.filter((x) => !x.esKit)) {
        const bodegaId = bodegaDe(l.bodegaId, sede?.bodegas ?? []);
        if (!bodegaId) return err(domainError('VALIDACION', 'La sede no tiene bodega de mostrador para reservar'));
        reservas.push({ lineaId: l.id, productoId: l.productoId, bodegaId, cantidadBase: l.cantidadBase });
      }
    }
    const ahora = this.reloj.ahora();
    const vigenteHasta = sumarDias(this.hoy(), cot.vigenciaDias);
    const reservaHasta = horas.value > 0 ? new Date(ahora.getTime() + horas.value * 3_600_000) : null;
    const t = totalesCotizacion(p.value.lineas, cot.valorFlete);
    const r = await this.repo.emitir(id, {
      lineas: p.value.lineas.map((l, i) => ({ ...l, id: cot.lineas[i]?.id as string })),
      totales: { subtotal: t.subtotal, impuestos: t.impuestos, total: t.total },
      listaPrecioId: p.value.listaPrecioId,
      emitidaEn: ahora,
      vigenteHasta,
      reservaHasta,
      reservas,
      aprobacionId: e.aprobacionId,
    });
    if (!r.ok) return r;
    await this.auditar(s, ip, 'EMITIR_COTIZACION', cot, null, {
      total: t.total,
      vigenteHasta,
      reservaHasta: reservaHasta?.toISOString() ?? null,
      reservas: reservas.length,
      aprobacionId: e.aprobacionId,
    });
    return ok({ vigenteHasta, reservaHasta: reservaHasta?.toISOString() ?? null });
  }

  async anular(s: SesionUsuario, id: string, motivo: string, ip: string): AsyncResult<void, DomainError> {
    const c = await this.visible(s, id);
    if (!c.ok) return c;
    if (!this.permisos(s, c.value).anular) {
      return err(domainError(c.value.estado === 'BORRADOR' ? 'PROHIBIDO' : 'TRANSICION_INVALIDA', c.value.estado === 'BORRADOR' ? 'Solo descarta un borrador quien puede editarlo' : 'Esta cotización no se puede anular con su rol o en su estado'));
    }
    const r = await this.repo.anular(id, { motivo, usuarioId: s.usuarioId, en: this.reloj.ahora() });
    if (!r.ok) return r;
    await this.auditar(s, ip, 'ANULAR_COTIZACION', c.value, { estado: c.value.estado }, { motivo });
    return ok(undefined);
  }

  async enviar(s: SesionUsuario, id: string, d: EnvioCotizacionValidado, ip: string): AsyncResult<void, DomainError> {
    const c = await this.visible(s, id);
    if (!c.ok) return c;
    if (!this.permisos(s, c.value).enviar) return err(domainError('TRANSICION_INVALIDA', 'Solo se envía una cotización emitida, y solo la suya'));
    await this.repo.registrarEnvio(id, this.reloj.ahora());
    await this.auditar(s, ip, 'ENVIAR_COTIZACION', c.value, null, { canal: d.canal, destino: d.destino });
    return ok(undefined);
  }

  /** Nueva cotización en borrador con el mismo cliente, obra y productos, a precios de hoy. */
  async duplicar(s: SesionUsuario, id: string, ip: string): AsyncResult<IdCreado & { numero: string }, DomainError> {
    const c = await this.visible(s, id);
    if (!c.ok) return c;
    if (!this.permisos(s, c.value).duplicar) return err(domainError('PROHIBIDO', 'Su rol no crea cotizaciones'));
    const parametros = leerParametros(await this.repo.parametros());
    const r = await this.crear(
      s,
      {
        clienteId: c.value.clienteId,
        direccionId: c.value.direccionId,
        sucursalId: c.value.sucursalId,
        vigenciaDias: parametros.vigenciaDias,
        valorFlete: c.value.valorFlete,
        condiciones: c.value.condiciones,
        observaciones: c.value.observaciones,
        lineas: c.value.lineas.map((l) => ({ productoUnidadId: l.productoUnidadId, cantidad: l.cantidad, descuentoManualPct: l.descuentoManualPct, bodegaId: l.bodegaId })),
      },
      ip,
    );
    if (r.ok) await this.auditar(s, ip, 'DUPLICAR_COTIZACION', c.value, null, { nuevaId: r.value.id, nuevoNumero: r.value.numero });
    return r;
  }

  async listar(s: SesionUsuario, f: FiltroCotizacionesValidado): Promise<ListaCotizaciones> {
    const hoy = this.hoy();
    const alcance = { vendedorId: veTodas(s) ? (f.vendedorId ?? null) : s.usuarioId, sucursales: s.sucursales.length ? s.sucursales : null };
    const { filas, total } = await this.repo.listar(f, alcance, hoy, POR_PAGINA);
    return {
      elementos: filas.map(({ estadoGuardado, ...x }) => ({ ...x, estado: estadoVista(estadoGuardado, x.vigenteHasta, hoy) })),
      total,
      pagina: f.pagina,
      porPagina: POR_PAGINA,
    };
  }

  async detalle(s: SesionUsuario, id: string): AsyncResult<CotizacionDetalle, DomainError> {
    const v = await this.visible(s, id);
    if (!v.ok) return v;
    const d = await this.repo.detalle(id);
    if (!d) return err(NO_EXISTE);
    const hoy = this.hoy();
    const [cartera, libre] = await Promise.all([this.clientes.cartera(d.cliente.id, hoy), this.precios.descuentoLibre().then(descuentoLibre)]);
    const credito = evaluarCredito({
      activo: d.cliente.activo,
      cupo: d.cliente.cupo,
      plazoDias: d.cliente.plazoDias,
      diasGracia: d.cliente.diasGracia,
      bloqueoManual: d.cliente.bloqueoMotivo,
      utilizado: cartera.utilizado,
      vencido: cartera.vencido,
    });
    const estado = estadoVista(d.estado, d.vigenteHasta, hoy);
    const ahora = this.reloj.ahora();
    return ok({
      id: d.id,
      numero: d.numero,
      estado,
      cliente: {
        id: d.cliente.id,
        razonSocial: d.cliente.razonSocial,
        tipoIdentificacion: d.cliente.tipoIdentificacion,
        identificacion: formatoNit(d.cliente.numeroIdentificacion, d.cliente.dv),
        email: d.cliente.email,
        telefono: d.cliente.telefono,
        direccion: d.cliente.direccion,
        ciudad: d.cliente.ciudad,
        plazoDias: d.cliente.plazoDias,
        estadoCredito: credito.estado,
      },
      obra: d.obra,
      vendedor: d.vendedor,
      sucursal: d.sucursal,
      lista: d.lista,
      vigenciaDias: d.vigenciaDias,
      vigenteHasta: d.vigenteHasta,
      creadoEn: d.creadoEn,
      emitidaEn: d.emitidaEn,
      reservaHasta: d.reservaHasta,
      reservaVigente: d.reservaHasta !== null && new Date(d.reservaHasta) > ahora && d.lineas.some((l) => dec(l.reservadaBase).gt(0)),
      condiciones: d.condiciones,
      observaciones: d.observaciones,
      valorFlete: d.valorFlete,
      subtotal: d.subtotal,
      impuestos: d.impuestos,
      total: d.total,
      lineas: d.lineas.map((l) => ({
        id: l.id,
        orden: l.orden,
        productoId: l.productoId,
        productoUnidadId: l.productoUnidadId,
        sku: l.sku,
        nombre: l.nombre,
        unidad: l.unidad,
        factor: l.factor,
        cantidad: l.cantidad,
        cantidadBase: l.cantidadBase,
        unidadBase: l.unidadBase,
        bodega: l.bodega,
        precioLista: l.precioLista,
        descuentoVolumenPct: l.descuentoVolumenPct,
        descuentoManualPct: l.descuentoManualPct,
        precioUnitario: l.precioUnitario,
        precioUnitarioConIva: conIva(l.precioUnitario, l.ivaPct),
        ivaPct: l.ivaPct,
        subtotal: l.subtotal,
        iva: l.iva,
        total: l.total,
        cantidadConvertidaBase: l.convertidaBase,
        cantidadReservadaBase: l.reservadaBase,
        pendienteBase: dec(l.cantidadBase).minus(dec(l.convertidaBase)).toString(),
      })),
      aprobacion: d.aprobacion,
      enviadaEn: d.enviadaEn,
      anulacion: d.anulacion,
      preventas: [...d.preventas],
      descuentoLibrePct: libre,
      requiereAutorizacion: estado === 'BORRADOR' && d.lineas.some((l) => dec(l.descuentoManualPct).gt(dec(libre))),
      permisos: permisosCotizacion(s, { vendedorId: d.vendedor.id, estado }),
    });
  }
}