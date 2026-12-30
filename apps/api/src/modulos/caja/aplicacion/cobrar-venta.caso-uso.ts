import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  type DatosCobroValidados, type FacturaEmitida, type Previsualizacion, type SolicitudPrevisualizacionValidada, contextoDescuentosVenta, contextoLiberarCupo,
} from '@nohemi/contracts';
import { type AsyncResult, type DomainError, dec, domainError, err, ok } from '@nohemi/domain-core';
import { RELOJ, type Reloj } from '../../../comun/tiempo/reloj';
import { ENTORNO, type Entorno } from '../../../config/entorno';
import { AUDITORIA, type RegistroAuditoria } from '../../auditoria/auditoria.puerto';
import { ConsumirAprobacion } from '../../autorizacion/aplicacion/consumir-aprobacion';
import { EmisorNumeracion } from '../../fiscal/aplicacion/emisor-numeracion';
import { fechaLocal } from '../../fiscal/dominio/numeracion';
import type { SesionUsuario } from '../../identidad/dominio/sesion';
import { ConsultarCredito } from '../../ventas/aplicacion/consultar-credito.caso-uso';
import { LiquidarPrecios } from '../../ventas/aplicacion/liquidar-precios.caso-uso';
import { PREVENTAS, type PreventasRepositorio } from '../../ventas/aplicacion/puertos-preventas';
import { conIva } from '../../ventas/dominio/cotizaciones';
import { clavePar, estadoVistaPreventa } from '../../ventas/dominio/preventas';
import {
  descuentoTotal, documentoSugerido, documentoVenta, planEntregas, resumirPagos, sumarDiasFecha, tipoNumeracion, totalesVenta,
} from '../dominio/cobro';
import { COBROS, type ClienteCobro, type CobrosRepositorio, type ContextoCaja, type LineaCobro } from './puertos-cobro';

const CONSUMIDOR_FINAL: ClienteCobro = {
  id: '',
  razonSocial: 'Consumidor final',
  identificacion: '222222222222',
  activo: true,
  plazoDias: 0,
  consumidorFinal: true,
  direcciones: [],
};

type LineaArmada = Omit<LineaCobro, 'entregarAhoraBase'> & { nombre: string; unidad: string; bodega: string };

interface VentaArmada {
  readonly preventa: { id: string; codigoTicket: string; vendedorId: string; vendedor: string; cotizacionId: string | null; observaciones: string | null } | null;
  readonly cliente: ClienteCobro;
  readonly lista: string;
  readonly lineas: readonly LineaArmada[];
  readonly requiereAutorizacion: boolean;
}

/**
 * RF-14 / RF-18 · Cobro en caja. Arma la venta desde el ticket de preventa (respeta sus precios ya
 * autorizados) o directamente con el motor de precios; recibe pagos mixtos que deben cuadrar al
 * peso; exige autorización para descuentos fuera del libre y para crédito bloqueado; numera sin
 * saltos y descarga el inventario a custodia en la misma transacción (CB-04). Reintentar la misma
 * operación devuelve la factura ya emitida (CB-01).
 */
@Injectable()
export class CobrarVenta {
  constructor(
    @Inject(COBROS) private readonly repo: CobrosRepositorio,
    @Inject(PREVENTAS) private readonly preventas: PreventasRepositorio,
    private readonly liquidador: LiquidarPrecios,
    private readonly credito: ConsultarCredito,
    private readonly aprobaciones: ConsumirAprobacion,
    private readonly emisor: EmisorNumeracion,
    @Inject(AUDITORIA) private readonly auditoria: RegistroAuditoria,
    @Inject(RELOJ) private readonly reloj: Reloj,
    @Inject(ENTORNO) private readonly entorno: Entorno,
  ) {}

  private async caja(s: SesionUsuario): AsyncResult<ContextoCaja, DomainError> {
    if (!s.terminal) return err(domainError('TRANSICION_INVALIDA', 'Inicie sesión desde una terminal POS para cobrar'));
    const c = await this.repo.contexto(s.terminal.id, s.usuarioId);
    if (!c) return err(domainError('TRANSICION_INVALIDA', `Abra su turno en la terminal ${s.terminal.codigo} antes de cobrar`));
    return ok(c);
  }

  private async armar(caja: ContextoCaja, d: SolicitudPrevisualizacionValidada): AsyncResult<VentaArmada, DomainError> {
    if (d.preventaId) {
      const p = await this.preventas.detalle(d.preventaId);
      if (!p || p.resumen.sucursal.id !== caja.sucursalId) return err(domainError('NO_ENCONTRADO', 'El ticket no existe en esta sede'));
      const estado = estadoVistaPreventa(p.resumen.estado, new Date(p.resumen.expiraEn), this.reloj.ahora());
      if (estado !== 'ABIERTA') return err(domainError('TRANSICION_INVALIDA', `El ticket ${p.resumen.codigoTicket} está ${estado.toLowerCase()}: no se puede cobrar`));
      const clienteId = p.resumen.cliente?.id ?? d.clienteId;
      const cliente = await this.clienteDe(clienteId);
      if (!cliente.ok) return cliente;
      return ok({
        preventa: { id: p.resumen.id, codigoTicket: p.resumen.codigoTicket, vendedorId: p.vendedorId, vendedor: p.resumen.vendedor.nombre, cotizacionId: p.resumen.cotizacion?.id ?? null, observaciones: p.observaciones },
        cliente: cliente.value,
        lista: 'Precios del ticket',
        requiereAutorizacion: false,
        lineas: p.lineas.map((l) => ({
          productoId: l.productoId,
          productoUnidadId: l.productoUnidadId,
          sku: l.sku,
          nombre: l.nombre,
          unidad: l.unidad,
          bodegaId: l.bodega.id,
          bodega: l.bodega.nombre,
          cantidad: l.cantidad,
          cantidadBase: l.cantidadBase,
          factor: l.factor,
          precioLista: l.precioLista,
          descuentoVolumenPct: l.descuentoVolumenPct,
          descuentoManualPct: l.descuentoManualPct,
          precioUnitario: l.precioUnitario,
          ivaPct: l.ivaPct,
          subtotal: l.subtotal,
          iva: l.iva,
          total: l.total,
        })),
      });
    }

    const cliente = await this.clienteDe(d.clienteId);
    if (!cliente.ok) return cliente;
    const bodegas = await this.repo.bodegasVenta(caja.sucursalId);
    const porDefecto = bodegas.find((b) => b.id === caja.bodegaDescargaId) ?? bodegas.find((b) => b.predeterminada) ?? bodegas[0];
    if (!porDefecto) return err(domainError('VALIDACION', 'La sede no tiene bodegas que despachen ventas'));
    const elegidas: { id: string; nombre: string }[] = [];
    for (const l of d.lineas) {
      const b = l.bodegaId ? bodegas.find((x) => x.id === l.bodegaId) : porDefecto;
      if (!b) return err(domainError('VALIDACION', 'Una bodega elegida no pertenece a la sede o no despacha ventas'));
      elegidas.push(b);
    }
    const liq = await this.liquidador.ejecutar({
      listaPrecioId: null,
      clienteId: cliente.value.consumidorFinal ? null : cliente.value.id,
      lineas: d.lineas.map((l) => ({ productoUnidadId: l.productoUnidadId, cantidad: l.cantidad, descuentoManualPct: l.descuentoManualPct })),
    });
    if (!liq.ok) return liq;
    const conError = liq.value.lineas.find((l) => l.error);
    if (conError?.error) return err(domainError(conError.error.codigo, `${conError.sku}: ${conError.error.mensaje}`, { sku: conError.sku }));
    return ok({
      preventa: null,
      cliente: cliente.value,
      lista: liq.value.lista.nombre,
      requiereAutorizacion: liq.value.requiereAutorizacion,
      lineas: liq.value.lineas.map((l, i) => ({
        productoId: l.productoId,
        productoUnidadId: l.productoUnidadId,
        sku: l.sku,
        nombre: l.nombre,
        unidad: l.unidad,
        bodegaId: elegidas[i]?.id as string,
        bodega: elegidas[i]?.nombre as string,
        cantidad: dec(l.cantidad).toString(),
        cantidadBase: l.cantidadBase,
        factor: l.factor,
        precioLista: l.precioLista ?? '0',
        descuentoVolumenPct: l.descuentoVolumenPct,
        descuentoManualPct: l.descuentoManualPct,
        precioUnitario: l.precioUnitario,
        ivaPct: l.ivaPct,
        subtotal: l.subtotal,
        iva: l.iva,
        total: l.total,
      })),
    });
  }

  private async clienteDe(id: string | null): AsyncResult<ClienteCobro, DomainError> {
    if (!id) return ok((await this.repo.consumidorFinal()) ?? CONSUMIDOR_FINAL);
    const c = await this.repo.cliente(id);
    if (!c) return err(domainError('VALIDACION', 'El cliente no existe', { campo: 'clienteId' }));
    if (!c.activo) return err(domainError('VALIDACION', `${c.razonSocial} está inactivo`, { campo: 'clienteId' }));
    return ok(c);
  }

  /** Totales, existencias, crédito y saldos a favor antes de recibir el pago. No bloquea nada. */
  async previsualizar(s: SesionUsuario, d: SolicitudPrevisualizacionValidada): AsyncResult<Previsualizacion, DomainError> {
    const caja = await this.caja(s);
    if (!caja.ok) return caja;
    const v = await this.armar(caja.value, d);
    if (!v.ok) return v;
    const venta = v.value;
    const [existencias, presentaciones, credito, saldosFavor] = await Promise.all([
      this.preventas.existencias(venta.lineas.map((l) => ({ productoId: l.productoId, bodegaId: l.bodegaId }))),
      this.repo.presentaciones(venta.lineas.map((l) => l.productoUnidadId)),
      venta.cliente.consumidorFinal ? Promise.resolve(null) : this.credito.ejecutar(venta.cliente.id).then((r) => (r.ok ? r.value.credito : null)),
      venta.cliente.consumidorFinal ? Promise.resolve([]) : this.repo.saldosFavor(venta.cliente.id),
    ]);
    // Lo pedido se suma por producto y bodega (varias presentaciones del mismo SKU)
    const pedido = new Map<string, { sku: string; base: ReturnType<typeof dec> }>();
    for (const l of venta.lineas) {
      const k = clavePar(l.productoId, l.bodegaId);
      pedido.set(k, { sku: l.sku, base: (pedido.get(k)?.base ?? dec(0)).plus(dec(l.cantidadBase)) });
    }
    const faltantes = [...pedido.entries()]
      .map(([k, p]) => ({ sku: p.sku, disponible: dec(existencias.get(k)?.disponible ?? '0'), solicitado: p.base, bloqueado: existencias.get(k)?.bloqueado ?? false }))
      .filter((x) => x.bloqueado || x.disponible.lt(x.solicitado))
      .map((x) => ({ sku: x.sku, disponible: x.bloqueado ? '0' : x.disponible.toString(), solicitado: x.solicitado.toString() }));
    return ok({
      preventa: venta.preventa ? { id: venta.preventa.id, codigoTicket: venta.preventa.codigoTicket, vendedor: venta.preventa.vendedor, observaciones: venta.preventa.observaciones } : null,
      cliente: {
        id: venta.cliente.consumidorFinal ? null : venta.cliente.id,
        razonSocial: venta.cliente.razonSocial,
        identificacion: venta.cliente.identificacion,
        consumidorFinal: venta.cliente.consumidorFinal,
        direcciones: [...venta.cliente.direcciones],
      },
      lista: venta.lista,
      lineas: venta.lineas.map((l) => ({
        productoId: l.productoId,
        productoUnidadId: l.productoUnidadId,
        sku: l.sku,
        nombre: l.nombre,
        unidad: l.unidad,
        factor: l.factor,
        pesable: presentaciones.get(l.productoUnidadId)?.pesable ?? false,
        esKit: presentaciones.get(l.productoUnidadId)?.esKit ?? false,
        bodega: { id: l.bodegaId, nombre: l.bodega },
        cantidad: l.cantidad,
        cantidadBase: l.cantidadBase,
        descuentoVolumenPct: dec(l.descuentoVolumenPct).toFixed(2),
        descuentoManualPct: dec(l.descuentoManualPct).toFixed(2),
        precioUnitarioConIva: conIva(l.precioUnitario, l.ivaPct),
        ivaPct: l.ivaPct,
        subtotal: l.subtotal,
        iva: l.iva,
        total: l.total,
        disponibleBase: existencias.get(clavePar(l.productoId, l.bodegaId))?.disponible ?? '0',
      })),
      ...totalesVenta(venta.lineas),
      requiereAutorizacionDescuento: venta.requiereAutorizacion,
      faltantes,
      credito,
      saldosFavor,
      documentoSugerido: documentoSugerido(venta.cliente.consumidorFinal),
    });
  }

  async cobrar(s: SesionUsuario, d: DatosCobroValidados, ip: string): AsyncResult<FacturaEmitida, DomainError> {
    const previa = await this.repo.porOperacion(d.operacionId);
    if (previa) return ok({ ...previa, repetida: true });
    const caja = await this.caja(s);
    if (!caja.ok) return caja;
    const v = await this.armar(caja.value, d);
    if (!v.ok) return v;
    const venta = v.value;
    const cliente = venta.cliente;
    const totales = totalesVenta(venta.lineas);

    const pagos = resumirPagos(totales.total, d.pagos);
    if (!pagos.ok) return pagos;
    // Saldo a favor y crédito son del cliente identificado
    const usaSaldo = d.pagos.some((p) => p.medio === 'SALDO_FAVOR');
    if ((usaSaldo || dec(pagos.value.credito).gt(0)) && cliente.consumidorFinal) {
      return err(domainError('VALIDACION', 'Identifique al cliente para pagar con crédito o saldo a favor', { campo: 'clienteId' }));
    }
    const tipo = documentoVenta(d.tipoDocumento, pagos.value.credito);
    if (!tipo.ok) return tipo;
    if (usaSaldo) {
      const saldos = await this.repo.saldosFavor(cliente.id);
      for (const p of d.pagos) {
        if (p.medio !== 'SALDO_FAVOR') continue;
        const sf = saldos.find((x) => x.id === p.saldoFavorId);
        if (!sf) return err(domainError('VALIDACION', 'El saldo a favor no es de este cliente o ya se usó', { campo: 'pagos' }));
        if (dec(p.valor).gt(dec(sf.saldo))) return err(domainError('VALIDACION', `El saldo a favor disponible es $${dec(sf.saldo).toFixed(2)}`, { campo: 'pagos' }));
      }
    }
    if (d.modalidad === 'DOMICILIO' && !cliente.direcciones.some((x) => x.id === d.direccionId)) {
      return err(domainError('VALIDACION', cliente.consumidorFinal ? 'Identifique al cliente para despachar a domicilio' : 'La dirección no es una obra activa del cliente', { campo: 'direccionId' }));
    }
    const plan = planEntregas(venta.lineas, d.modalidad, d.entregasAhora);
    if (!plan.ok) return plan;

    let aprobacionDescuentoId: string | null = null;
    if (venta.requiereAutorizacion) {
      if (!d.aprobacionDescuentoId) return err(domainError('REQUIERE_APROBACION', 'Hay descuentos por encima del libre: un supervisor debe autorizarlos', { accion: 'venta:descuento_extra' }));
      const a = await this.aprobaciones.ejecutar({
        aprobacionId: d.aprobacionDescuentoId,
        solicitanteId: s.usuarioId,
        accion: 'venta:descuento_extra',
        recursoId: null,
        contexto: contextoDescuentosVenta(cliente.consumidorFinal ? null : cliente.id, venta.lineas),
      });
      if (!a.ok) return a;
      aprobacionDescuentoId = d.aprobacionDescuentoId;
    }

    let aprobacionCreditoId: string | null = null;
    if (dec(pagos.value.credito).gt(0)) {
      const c = await this.credito.ejecutar(cliente.id, pagos.value.credito);
      if (!c.ok) return c;
      if (!c.value.aprobado) {
        if (c.value.credito.estado === 'CONTADO' || c.value.credito.estado === 'INACTIVO') return err(domainError('VALIDACION', c.value.motivo ?? 'El cliente no tiene crédito', { campo: 'pagos' }));
        if (!d.aprobacionCreditoId) return err(domainError('REQUIERE_APROBACION', c.value.motivo ?? 'El crédito requiere autorización', { accion: 'cliente:liberar_cupo' }));
        const a = await this.aprobaciones.ejecutar({
          aprobacionId: d.aprobacionCreditoId,
          solicitanteId: s.usuarioId,
          accion: 'cliente:liberar_cupo',
          recursoId: cliente.id,
          contexto: contextoLiberarCupo(cliente.id, pagos.value.credito),
        });
        if (!a.ok) return a;
        aprobacionCreditoId = d.aprobacionCreditoId;
      }
    }

    const ahora = this.reloj.ahora();
    const fechaContable = fechaLocal(ahora, this.entorno.ZONA_HORARIA);
    const r = await this.repo.registrar(
      {
        facturaId: randomUUID(),
        operacionId: d.operacionId,
        tipo: tipo.value,
        caja: caja.value,
        cajeroId: s.usuarioId,
        vendedorId: venta.preventa?.vendedorId ?? s.usuarioId,
        clienteId: cliente.consumidorFinal ? null : cliente.id,
        preventaId: venta.preventa?.id ?? null,
        cotizacionId: venta.preventa?.cotizacionId ?? null,
        modalidad: d.modalidad,
        direccionId: d.modalidad === 'DOMICILIO' ? d.direccionId : null,
        fechaEmision: ahora,
        fechaContable,
        fechaVencimiento: dec(pagos.value.credito).gt(0) ? sumarDiasFecha(fechaContable, Math.max(cliente.plazoDias, 0)) : null,
        ...totales,
        descuento: descuentoTotal(venta.lineas),
        credito: pagos.value.credito,
        observaciones: d.observaciones,
        aprobacionDescuentoId,
        aprobacionCreditoId,
        lineas: venta.lineas.map((l) => ({ ...l, entregarAhoraBase: plan.value.get(l.productoUnidadId) ?? '0' })),
        pagos: d.pagos,
      },
      (fiscal) => this.emisor.siguiente(fiscal, { tipoDocumento: tipoNumeracion(tipo.value), terminalId: caja.value.terminalId, sucursalId: caja.value.sucursalId }),
    );
    if (!r.ok) {
      // Dos envíos simultáneos de la misma operación: gana el primero
      if (r.error.detalle?.restriccion === 'factura_offline_uuid_key') {
        const ya = await this.repo.porOperacion(d.operacionId);
        if (ya) return ok({ ...ya, repetida: true });
      }
      return r;
    }
    await this.auditoria.registrar({
      modulo: 'CAJA',
      accion: 'FACTURAR',
      entidad: 'factura',
      entidadId: r.value.id,
      documento: r.value.documento,
      usuarioId: s.usuarioId,
      terminalId: caja.value.terminalId,
      ip,
      valorAnterior: null,
      valorNuevo: {
        tipo: tipo.value,
        cliente: cliente.razonSocial,
        preventa: venta.preventa?.codigoTicket ?? null,
        total: totales.total,
        pagos: d.pagos.map((p) => ({ medio: p.medio, valor: p.valor })),
        modalidad: d.modalidad,
        descuentoAutorizado: aprobacionDescuentoId !== null,
        creditoLiberado: aprobacionCreditoId !== null,
      },
    });
    return ok({
      id: r.value.id,
      documento: r.value.documento,
      tipo: tipo.value,
      total: totales.total,
      cambio: pagos.value.cambio,
      credito: pagos.value.credito,
      alistamientos: [...r.value.alistamientos],
      pendientesConfirmacion: pagos.value.pendientesConfirmacion,
      repetida: false,
    });
  }
}