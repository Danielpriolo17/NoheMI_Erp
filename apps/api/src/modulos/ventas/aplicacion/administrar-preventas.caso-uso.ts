import { Inject, Injectable } from '@nestjs/common';
import {
  type DatosPreventaValidados, type FiltroPreventasValidado, type ListaPreventas, type OpcionesPreventa, type PreventaCreada, type PreventaDetalle,
  contextoDescuentosVenta,
} from '@nohemi/contracts';
import { type AsyncResult, type DomainError, dec, domainError, err, ok } from '@nohemi/domain-core';
import { RELOJ, type Reloj } from '../../../comun/tiempo/reloj';
import { ConsumirAprobacion } from '../../autorizacion/aplicacion/consumir-aprobacion';
import { AUDITORIA, type RegistroAuditoria } from '../../auditoria/auditoria.puerto';
import type { SesionUsuario } from '../../identidad/dominio/sesion';
import { conIva } from '../dominio/cotizaciones';
import { descuentoLibre } from '../dominio/precios';
import { clavePar, estadoVistaPreventa, permisosPreventa, totalesPreventa, validarExistencias, veTodasPreventas } from '../dominio/preventas';
import { bodegaDe, leerParametros } from './administrar-cotizaciones.caso-uso';
import { LiquidarPrecios } from './liquidar-precios.caso-uso';
import { CLIENTES, type ClientesRepositorio, PRECIOS, type PreciosRepositorio } from './puertos';
import { COTIZACIONES, type CotizacionesRepositorio } from './puertos-cotizaciones';
import { type LineaPreventaNueva, PREVENTAS, type PreventaRef, type PreventasRepositorio } from './puertos-preventas';

const POR_PAGINA = 50;
const NO_EXISTE = domainError('NO_ENCONTRADO', 'La preventa no existe');

/**
 * RF-14a · Preventa de mostrador: el vendedor arma el pedido con la liquidación del POS (lista del
 * cliente, volumen, descuento manual con piso de margen) y entrega un ticket con código de barras
 * que cualquier caja de la sede escanea y cobra. No descuenta ni reserva inventario: aquí solo se
 * alerta si no alcanza; el cobro valida de nuevo con bloqueo transaccional (CB-04).
 */
@Injectable()
export class AdministrarPreventas {
  constructor(
    @Inject(PREVENTAS) private readonly repo: PreventasRepositorio,
    @Inject(COTIZACIONES) private readonly cotizaciones: CotizacionesRepositorio,
    @Inject(CLIENTES) private readonly clientes: ClientesRepositorio,
    @Inject(PRECIOS) private readonly precios: PreciosRepositorio,
    private readonly liquidador: LiquidarPrecios,
    private readonly aprobaciones: ConsumirAprobacion,
    @Inject(AUDITORIA) private readonly auditoria: RegistroAuditoria,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  private operaSucursal = (s: SesionUsuario, sucursalId: string) => s.sucursales.length === 0 || s.sucursales.includes(sucursalId);

  private auditar(s: SesionUsuario, ip: string, accion: string, ref: { id: string; codigoTicket: string }, anterior: Record<string, unknown> | null, nuevo: Record<string, unknown> | null) {
    return this.auditoria.registrar({
      modulo: 'VENTAS',
      accion,
      entidad: 'preventa',
      entidadId: ref.id,
      documento: ref.codigoTicket,
      usuarioId: s.usuarioId,
      terminalId: s.terminal?.id ?? null,
      ip,
      valorAnterior: anterior,
      valorNuevo: nuevo,
    });
  }

  async opciones(s: SesionUsuario): Promise<OpcionesPreventa> {
    const [sucursales, parametros, libre] = await Promise.all([
      this.cotizaciones.sedes(s.sucursales.length ? s.sucursales : null),
      this.cotizaciones.parametros().then(leerParametros),
      this.precios.descuentoLibre().then(descuentoLibre),
    ]);
    const deTerminal = s.terminal ? await this.repo.sucursalDeTerminal(s.terminal.id) : null;
    const predeterminada = sucursales.find((x) => x.id === deTerminal)?.id ?? (sucursales.length === 1 ? (sucursales[0]?.id ?? null) : null);
    return { sucursales, sucursalPredeterminada: predeterminada, vigenciaHoras: parametros.vigenciaPreventaHoras, descuentoLibrePct: libre };
  }

  async crear(s: SesionUsuario, d: DatosPreventaValidados, ip: string): AsyncResult<PreventaCreada, DomainError> {
    if (!this.operaSucursal(s, d.sucursalId)) return err(domainError('VALIDACION', 'No opera en esa sede', { campo: 'sucursalId' }));
    const [sede] = await this.cotizaciones.sedes([d.sucursalId]);
    if (!sede) return err(domainError('VALIDACION', 'La sede no existe o está inactiva', { campo: 'sucursalId' }));
    if (d.clienteId) {
      const cliente = await this.clientes.referencia(d.clienteId);
      if (!cliente) return err(domainError('VALIDACION', 'El cliente no existe', { campo: 'clienteId' }));
      if (!cliente.activo) return err(domainError('VALIDACION', `${cliente.razonSocial} está inactivo`, { campo: 'clienteId' }));
    }
    const bodegas: string[] = [];
    for (const l of d.lineas) {
      if (l.bodegaId && !sede.bodegas.some((b) => b.id === l.bodegaId)) return err(domainError('VALIDACION', 'Una bodega elegida no pertenece a la sede o no despacha ventas'));
      const b = bodegaDe(l.bodegaId, sede.bodegas);
      if (!b) return err(domainError('VALIDACION', 'La sede no tiene bodega de mostrador'));
      bodegas.push(b);
    }

    const liq = await this.liquidador.ejecutar({
      listaPrecioId: null,
      clienteId: d.clienteId,
      lineas: d.lineas.map((l) => ({ productoUnidadId: l.productoUnidadId, cantidad: l.cantidad, descuentoManualPct: l.descuentoManualPct })),
    });
    if (!liq.ok) return liq;
    const conError = liq.value.lineas.find((l) => l.error);
    if (conError?.error) return err(domainError(conError.error.codigo, `${conError.sku}: ${conError.error.mensaje}`, { sku: conError.sku }));

    const lineas: LineaPreventaNueva[] = liq.value.lineas.map((l, i) => ({
      orden: i + 1,
      productoId: l.productoId,
      productoUnidadId: l.productoUnidadId,
      bodegaId: bodegas[i] as string,
      cantidad: dec(l.cantidad).toString(),
      cantidadBase: l.cantidadBase,
      precioLista: l.precioLista ?? '0',
      descuentoVolumenPct: l.descuentoVolumenPct,
      descuentoManualPct: l.descuentoManualPct,
      precioUnitario: l.precioUnitario,
      ivaPct: l.ivaPct,
      subtotal: l.subtotal,
      iva: l.iva,
      total: l.total,
    }));

    // Alerta temprana de existencias (sin bloqueo): no se entregan tickets que la caja no podrá cobrar
    const existencias = await this.repo.existencias(lineas.map((l) => ({ productoId: l.productoId, bodegaId: l.bodegaId })));
    const stock = validarExistencias(
      lineas.map((l, i) => ({ productoId: l.productoId, bodegaId: l.bodegaId, sku: liq.value.lineas[i]?.sku ?? '', cantidadBase: l.cantidadBase })),
      existencias,
    );
    if (!stock.ok) return stock;

    let aprobacionId: string | null = null;
    if (liq.value.requiereAutorizacion) {
      if (!d.aprobacionId) {
        return err(domainError('REQUIERE_APROBACION', 'Hay descuentos por encima del libre: un supervisor debe autorizarlos', { accion: 'venta:descuento_extra' }));
      }
      const a = await this.aprobaciones.ejecutar({
        aprobacionId: d.aprobacionId,
        solicitanteId: s.usuarioId,
        accion: 'venta:descuento_extra',
        recursoId: null,
        contexto: contextoDescuentosVenta(d.clienteId, liq.value.lineas),
      });
      if (!a.ok) return a;
      aprobacionId = d.aprobacionId;
    }

    const parametros = leerParametros(await this.cotizaciones.parametros());
    const expiraEn = new Date(this.reloj.ahora().getTime() + parametros.vigenciaPreventaHoras * 3_600_000);
    const totales = totalesPreventa(lineas);
    const r = await this.repo.crear({
      clienteId: d.clienteId,
      vendedorId: s.usuarioId,
      sucursalId: d.sucursalId,
      terminalId: s.terminal?.id ?? null,
      expiraEn,
      ...totales,
      observaciones: d.observaciones,
      aprobacionId,
      lineas,
    });
    if (!r.ok) return r;
    await this.auditar(s, ip, 'CREAR_PREVENTA', r.value, null, {
      cliente: liq.value.cliente?.razonSocial ?? 'Consumidor final',
      lista: liq.value.lista.nombre,
      lineas: lineas.length,
      total: totales.total,
      descuentoAutorizado: aprobacionId !== null,
    });
    return ok({ id: r.value.id, codigoTicket: r.value.codigoTicket, expiraEn: expiraEn.toISOString(), total: totales.total, recalculada: false });
  }

  /** Existe y la sesión puede verla: de sus sedes y, con alcance PROPIO, solo las suyas. */
  private async visible(s: SesionUsuario, id: string): AsyncResult<PreventaRef, DomainError> {
    const p = await this.repo.referencia(id);
    if (!p || !this.operaSucursal(s, p.sucursalId) || (!veTodasPreventas(s) && p.vendedorId !== s.usuarioId)) return err(NO_EXISTE);
    return ok(p);
  }

  async listar(s: SesionUsuario, f: FiltroPreventasValidado): Promise<ListaPreventas> {
    const ahora = this.reloj.ahora();
    const alcance = { vendedorId: veTodasPreventas(s) ? null : s.usuarioId, sucursales: s.sucursales.length ? s.sucursales : null };
    const { elementos, total } = await this.repo.listar(f, alcance, ahora, POR_PAGINA);
    return {
      elementos: elementos.map((x) => ({ ...x, estado: estadoVistaPreventa(x.estado, new Date(x.expiraEn), ahora) })),
      total,
      pagina: f.pagina,
      porPagina: POR_PAGINA,
    };
  }

  async detalle(s: SesionUsuario, id: string): AsyncResult<PreventaDetalle, DomainError> {
    const v = await this.visible(s, id);
    if (!v.ok) return v;
    const d = await this.repo.detalle(id);
    if (!d) return err(NO_EXISTE);
    const ahora = this.reloj.ahora();
    const estado = estadoVistaPreventa(d.resumen.estado, new Date(d.resumen.expiraEn), ahora);
    const existencias = estado === 'ABIERTA' ? await this.repo.existencias(d.lineas.map((l) => ({ productoId: l.productoId, bodegaId: l.bodega.id }))) : new Map();
    return ok({
      ...d.resumen,
      estado,
      subtotal: d.subtotal,
      impuestos: d.impuestos,
      observaciones: d.observaciones,
      descuentoAutorizado: d.descuentoAutorizado,
      cobradaEn: d.cobradaEn?.toISOString() ?? null,
      anulacion: d.anulacion ? { en: d.anulacion.en.toISOString(), por: d.anulacion.por, motivo: d.anulacion.motivo } : null,
      permisos: permisosPreventa(s, { vendedorId: d.vendedorId, estado }),
      lineasDetalle: d.lineas.map((l) => ({
        ...l,
        precioUnitarioConIva: conIva(l.precioUnitario, l.ivaPct),
        disponibleBase: existencias.get(clavePar(l.productoId, l.bodega.id))?.disponible ?? '0',
      })),
    });
  }

  /** El cajero escanea el ticket: lo busca en las sedes donde opera. */
  async porTicket(s: SesionUsuario, codigo: string): AsyncResult<PreventaDetalle, DomainError> {
    const id = await this.repo.idPorTicket(codigo);
    if (!id) return err(domainError('NO_ENCONTRADO', `No existe el ticket ${codigo}`));
    return this.detalle(s, id);
  }

  async anular(s: SesionUsuario, id: string, motivo: string, ip: string): AsyncResult<void, DomainError> {
    const v = await this.visible(s, id);
    if (!v.ok) return v;
    const ahora = this.reloj.ahora();
    const estado = estadoVistaPreventa(v.value.estado, v.value.expiraEn, ahora);
    if (estado !== 'ABIERTA') return err(domainError('TRANSICION_INVALIDA', `La preventa ${v.value.codigoTicket} está ${estado.toLowerCase()}: no se puede anular`));
    if (!permisosPreventa(s, { vendedorId: v.value.vendedorId, estado }).anular) return err(domainError('PROHIBIDO', 'Solo el vendedor que la creó o la caja pueden anular esta preventa'));
    const r = await this.repo.anular(id, s.usuarioId, motivo, ahora);
    if (!r.ok) return r;
    await this.auditar(s, ip, 'ANULAR_PREVENTA', v.value, { estado: 'ABIERTA', total: v.value.total }, { estado: 'ANULADA', motivo });
    return ok(undefined);
  }
}