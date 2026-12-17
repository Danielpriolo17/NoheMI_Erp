import { Inject, Injectable } from '@nestjs/common';
import type {
  AprobacionRecepcionValidada, ListaRecepciones, NuevaRecepcionValidada, RecepcionDetalle, RecepcionRegistrada, RecepcionResumen,
} from '@nohemi/contracts';
import { type AsyncResult, type DomainError, dec, domainError, err, ok } from '@nohemi/domain-core';
import { RELOJ, type Reloj } from '../../../comun/tiempo/reloj';
import { ENTORNO, type Entorno } from '../../../config/entorno';
import { AUDITORIA, type RegistroAuditoria } from '../../auditoria/auditoria.puerto';
import { type SesionUsuario, tienePermiso } from '../../identidad/dominio/sesion';
import { fechaContable } from '../../inventario/dominio/fecha';
import { ESTADOS_ABIERTOS } from '../dominio/orden-compra';
import { type LineaValorable, compararConteo, condicionesPago, costoBaseOc, validarConteo, valorarRecepcion } from '../dominio/recepcion';
import {
  type AplicacionRecepcion, type ContextoRecepcion, type FilaRecepcionResumen, type LineaOcParaRecepcion, RECEPCIONES, type RecepcionesRepositorio,
} from './puertos';

const LIMITE = 100;
const NO_VISIBLE = domainError('NO_ENCONTRADO', 'La recepción no existe');
const operaSucursal = (s: SesionUsuario, sucursalId: string) => s.sucursales.length === 0 || s.sucursales.includes(sucursalId);

/** Vista ciega de la recepción (bodeguero, despachador): ve lo que contó, nunca lo pedido ni los costos. */
export const recepcionCiega = (s: SesionUsuario): boolean => s.permisos['recepcion:leer'] === 'PROPIO' && !tienePermiso(s, 'recepcion:aprobar');

/**
 * RF-08 · CB-07 barrera 1 · Recepción ciega contra la OC.
 * Sin diferencias ni gastos, entra directo al Kardex y se causa en CxP. Con diferencias
 * (faltantes, sobrantes, averías) o con flete/seguro, queda un acta que aprueba otro gerente.
 */
@Injectable()
export class RecibirMercancia {
  constructor(
    @Inject(RECEPCIONES) private readonly repo: RecepcionesRepositorio,
    @Inject(AUDITORIA) private readonly auditoria: RegistroAuditoria,
    @Inject(RELOJ) private readonly reloj: Reloj,
    @Inject(ENTORNO) private readonly entorno: Entorno,
  ) {}

  async registrar(s: SesionUsuario, d: NuevaRecepcionValidada, ip: string): AsyncResult<RecepcionRegistrada, DomainError> {
    const series = d.lineas.flatMap((l) => l.series.map((numero) => ({ productoId: l.productoId, numero })));
    const ctx = await this.repo.contexto(d.ordenCompraId, d.lineas.map((l) => l.productoId), series, d.facturaNumero);
    const oc = ctx.oc;
    if (!oc || !operaSucursal(s, oc.sucursalId)) return err(domainError('NO_ENCONTRADO', 'La orden de compra no existe'));
    if (!ESTADOS_ABIERTOS.includes(oc.estado)) return err(domainError('TRANSICION_INVALIDA', `La OC ${oc.numero} no tiene mercancía por recibir`));
    if (oc.recepcionAbierta) return err(domainError('TRANSICION_INVALIDA', `La OC ${oc.numero} ya tiene la recepción ${oc.recepcionAbierta} pendiente de aprobación`));
    if (s.usuarioId === oc.creadaPorId || s.usuarioId === oc.aprobadaPorId) {
      return err(domainError('SOD', 'Quien elaboró o aprobó la orden de compra no puede recibir la mercancía'));
    }
    if (ctx.facturaUsada) return err(domainError('DUPLICADO', `La factura ${d.facturaNumero} de este proveedor ya fue registrada`, { campo: 'facturaNumero' }));

    const conteo = validarConteo(d.lineas, ctx.productos);
    if (!conteo.ok) return conteo;
    for (const [i, l] of d.lineas.entries()) {
      const p = ctx.productos.get(l.productoId);
      if (p && !p.activo && dec(l.contadaBase).gt(0)) return err(domainError('SKU_BLOQUEADO', `${p.sku} no está activo: no se puede recibir`, { linea: i + 1 }));
      const repetida = l.series.find((n) => ctx.seriesExistentes.has(`${l.productoId}|${n}`));
      if (repetida) return err(domainError('DUPLICADO', `La serie ${repetida} de ${p?.sku ?? ''} ya existe en el sistema`, { linea: i + 1 }));
    }

    const lineasOc = new Map(oc.lineas.map((l) => [l.productoId, l]));
    const comparacion = compararConteo(
      oc.lineas.map((l) => ({ lineaOcId: l.lineaOcId, productoId: l.productoId, pendienteBase: pendiente(l) })),
      d.lineas,
    );
    const revision: ('DIFERENCIAS' | 'GASTOS')[] = [];
    if (comparacion.discrepancias.length > 0) revision.push('DIFERENCIAS');
    if (dec(d.valorFlete).plus(dec(d.valorSeguro)).gt(0)) revision.push('GASTOS');

    const fecha = fechaContable(this.reloj.ahora(), this.entorno.ZONA_HORARIA);
    const cabecera = {
      ordenCompraId: oc.id,
      bodegaId: oc.bodegaId,
      facturaNumero: d.facturaNumero,
      remisionProveedor: d.remisionProveedor,
      valorFlete: d.valorFlete,
      valorSeguro: d.valorSeguro,
      recibidoPorId: s.usuarioId,
      fechaContable: fecha,
      lineas: d.lineas.map((l) => ({
        productoId: l.productoId,
        lineaOcId: lineasOc.get(l.productoId)?.lineaOcId ?? null,
        contadaBase: l.contadaBase,
        averiadaBase: l.averiadaBase,
        series: l.series,
        observacion: l.observacion,
      })),
      discrepancias: comparacion.discrepancias.map((x) => ({ tipo: x.tipo, productoId: x.productoId, cantidadBase: x.cantidadBase })),
    };

    let aplicacion: AplicacionRecepcion | null = null;
    if (revision.length === 0) {
      const a = this.armarAplicacion(ctx, {
        lineas: cabecera.lineas,
        aceptadas: new Map(comparacion.lineas.map((l) => [l.productoId, l.aceptadaBase])),
        costosNoPedidos: new Map(),
        flete: '0',
        seguro: '0',
        facturaNumero: d.facturaNumero,
        fecha,
        usuarioId: s.usuarioId,
        terminalId: s.terminal?.id ?? null,
        aprobadorId: null,
        cerrarSaldo: false,
        sobrantesAceptados: new Set(),
        observacion: null,
      });
      if (!a.ok) return a;
      aplicacion = a.value;
    }

    const r = await this.repo.registrar(cabecera, aplicacion);
    if (!r.ok) return r;
    await this.auditoria.registrar({
      modulo: 'COMPRAS',
      accion: aplicacion ? 'RECEPCION_APLICADA' : 'RECEPCION_CON_ACTA',
      entidad: 'recepcion',
      entidadId: r.value.id,
      documento: r.value.numero,
      usuarioId: s.usuarioId,
      terminalId: s.terminal?.id ?? null,
      ip,
      valorAnterior: null,
      valorNuevo: {
        ordenCompra: oc.numero,
        factura: d.facturaNumero,
        revision,
        conteo: d.lineas.map((l) => ({ productoId: l.productoId, contada: l.contadaBase, averiada: l.averiadaBase, series: l.series.length })),
        discrepancias: comparacion.discrepancias,
      },
    });
    return ok({ id: r.value.id, numero: r.value.numero, estado: aplicacion ? 'APROBADA' : 'PENDIENTE_APROBACION', revision });
  }

  async aprobar(s: SesionUsuario, id: string, d: AprobacionRecepcionValidada, ip: string): AsyncResult<void, DomainError> {
    const r = await this.repo.paraAprobar(id);
    if (!r || !operaSucursal(s, r.sucursalId)) return err(NO_VISIBLE);
    if (r.estado !== 'PENDIENTE_APROBACION') return err(domainError('TRANSICION_INVALIDA', `La recepción ${r.numero} ya fue decidida`));
    if (r.recibidoPorId === s.usuarioId) return err(domainError('SOD', 'Quien recibió la mercancía no puede aprobar el acta de discrepancias'));

    const ctx = await this.repo.contexto(r.ordenCompraId, r.lineas.map((l) => l.productoId), [], '');
    if (!ctx.oc) return err(domainError('NO_ENCONTRADO', 'La orden de compra no existe'));
    const decisiones = new Map(d.decisiones.map((x) => [x.lineaId, x]));
    const sobrantes = new Set(r.actas.filter((a) => a.tipo === 'SOBRANTE').map((a) => a.productoId));
    const lineasOc = new Map(ctx.oc.lineas.map((l) => [l.productoId, l]));

    const aceptadas = new Map<string, string>();
    const costosNoPedidos = new Map<string, string>();
    const sobrantesAceptados = new Set<string>();
    for (const l of r.lineas) {
      const p = ctx.productos.get(l.productoId);
      const buenas = dec(l.contadaBase).minus(dec(l.averiadaBase));
      if (!sobrantes.has(l.productoId)) {
        aceptadas.set(l.productoId, buenas.toString());
        continue;
      }
      const decision = decisiones.get(l.id);
      const aceptar = decision?.aceptar ?? false;
      const oc = lineasOc.get(l.productoId);
      if (aceptar) {
        sobrantesAceptados.add(l.productoId);
        if (!oc) {
          if (!decision?.costoUnitarioBase) return err(domainError('VALIDACION', `${p?.sku ?? 'El producto'} no estaba en la OC: indique su costo por unidad base para aceptarlo`, { lineaId: l.id }));
          costosNoPedidos.set(l.productoId, decision.costoUnitarioBase);
        }
        aceptadas.set(l.productoId, buenas.toString());
        continue;
      }
      // Sobrante devuelto: entra solo lo pendiente de la OC
      if (p?.controlaSerie) {
        return err(domainError('VALIDACION', `${p.sku} controla serie: no se puede devolver solo parte de lo contado; acepte el sobrante o rechace la recepción`, { lineaId: l.id }));
      }
      const tope = oc ? dec(pendiente(oc)) : dec(0);
      aceptadas.set(l.productoId, (buenas.lt(tope) ? buenas : tope).toString());
    }

    const a = this.armarAplicacion(ctx, {
      lineas: r.lineas,
      aceptadas,
      costosNoPedidos,
      flete: d.valorFlete ?? r.valorFlete,
      seguro: d.valorSeguro ?? r.valorSeguro,
      facturaNumero: r.facturaNumero,
      fecha: fechaContable(this.reloj.ahora(), this.entorno.ZONA_HORARIA),
      usuarioId: s.usuarioId,
      terminalId: s.terminal?.id ?? null,
      aprobadorId: s.usuarioId,
      cerrarSaldo: d.cerrarSaldo,
      sobrantesAceptados,
      observacion: d.observacion,
    });
    if (!a.ok) return a;
    const aplicada = await this.repo.aplicar(id, a.value);
    if (!aplicada.ok) return aplicada;
    await this.auditoria.registrar({
      modulo: 'COMPRAS',
      accion: 'APROBAR_RECEPCION',
      entidad: 'recepcion',
      entidadId: id,
      documento: r.numero,
      usuarioId: s.usuarioId,
      terminalId: s.terminal?.id ?? null,
      ip,
      valorAnterior: { estado: r.estado, valorFlete: r.valorFlete, valorSeguro: r.valorSeguro },
      valorNuevo: {
        estado: 'APROBADA',
        valorFlete: a.value.valorFlete,
        valorSeguro: a.value.valorSeguro,
        cerrarSaldo: d.cerrarSaldo,
        sobrantesAceptados: [...sobrantesAceptados],
        observacion: d.observacion,
        cxp: a.value.cxp?.total ?? null,
      },
    });
    return ok(undefined);
  }

  async rechazar(s: SesionUsuario, id: string, motivo: string, ip: string): AsyncResult<void, DomainError> {
    const r = await this.repo.paraAprobar(id);
    if (!r || !operaSucursal(s, r.sucursalId)) return err(NO_VISIBLE);
    if (r.estado !== 'PENDIENTE_APROBACION') return err(domainError('TRANSICION_INVALIDA', `La recepción ${r.numero} ya fue decidida`));
    if (r.recibidoPorId === s.usuarioId) return err(domainError('SOD', 'Quien recibió la mercancía no puede decidir el acta de discrepancias'));
    const x = await this.repo.rechazar(id, s.usuarioId, this.reloj.ahora(), motivo);
    if (!x.ok) return x;
    await this.auditoria.registrar({
      modulo: 'COMPRAS',
      accion: 'RECHAZAR_RECEPCION',
      entidad: 'recepcion',
      entidadId: id,
      documento: r.numero,
      usuarioId: s.usuarioId,
      terminalId: s.terminal?.id ?? null,
      ip,
      valorAnterior: { estado: r.estado },
      valorNuevo: { estado: 'RECHAZADA', motivo },
    });
    return ok(undefined);
  }

  async listar(s: SesionUsuario, f: { q?: string | undefined; estado?: RecepcionResumen['estado'] | undefined; ordenCompraId?: string | undefined }): Promise<ListaRecepciones> {
    const ciega = recepcionCiega(s);
    const filas = await this.repo.listar({ ...f, sucursales: s.sucursales.length ? s.sucursales : null }, LIMITE + 1);
    return { elementos: filas.slice(0, LIMITE).map((x) => resumen(x, ciega)), hayMas: filas.length > LIMITE, ciega };
  }

  async detalle(s: SesionUsuario, id: string): AsyncResult<RecepcionDetalle, DomainError> {
    const d = await this.repo.detalle(id);
    if (!d || !operaSucursal(s, d.sucursalId)) return err(NO_VISIBLE);
    const ciega = recepcionCiega(s);
    const { sucursalId: _s, ...resto } = d;
    if (!ciega) return ok({ ...resto, ciega });
    const { total: _t, discrepancias: _d, acta: _a, costos: _c, cuentaPorPagar: _x, valorFlete: _f, valorSeguro: _sg, ...visible } = resto;
    return ok({
      ...visible,
      ciega,
      lineasDetalle: resto.lineasDetalle.map(({ esperadaBase: _e, aceptadaBase: _ac, costoOcBase: _co, costoEntradaBase: _ce, ...l }) => l),
    });
  }

  /** Valoriza lo aceptado, prorratea gastos y arma la cuenta por pagar. */
  private armarAplicacion(
    ctx: ContextoRecepcion,
    x: {
      lineas: readonly { productoId: string; lineaOcId: string | null; series: readonly string[] }[];
      aceptadas: ReadonlyMap<string, string>;
      costosNoPedidos: ReadonlyMap<string, string>;
      flete: string;
      seguro: string;
      facturaNumero: string;
      fecha: string;
      usuarioId: string;
      terminalId: string | null;
      aprobadorId: string | null;
      cerrarSaldo: boolean;
      sobrantesAceptados: ReadonlySet<string>;
      observacion: string | null;
    },
  ) {
    const oc = ctx.oc;
    if (!oc || !ctx.proveedor) return err(domainError('NO_ENCONTRADO', 'La orden de compra no existe'));
    const lineasOc = new Map(oc.lineas.map((l) => [l.productoId, l]));
    const valorables: LineaValorable[] = x.lineas.map((l) => {
      const lo = lineasOc.get(l.productoId);
      return {
        clave: l.productoId,
        aceptadaBase: x.aceptadas.get(l.productoId) ?? '0',
        costoBase: lo ? costoBaseOc(lo.costoUnitario, lo.descuentoPct, lo.factor).toString() : (x.costosNoPedidos.get(l.productoId) ?? '0'),
        tarifaPct: lo ? lo.tarifaPct : (ctx.productos.get(l.productoId)?.tarifaPct ?? null),
      };
    });
    const v = valorarRecepcion(valorables, x.flete, x.seguro);
    if (!v.ok) return v;
    const pago = condicionesPago(x.fecha, ctx.proveedor);
    return ok<AplicacionRecepcion>({
      aprobadorId: x.aprobadorId,
      ahora: this.reloj.ahora(),
      terminalId: x.terminalId,
      usuarioId: x.usuarioId,
      fechaContable: x.fecha,
      valorFlete: x.flete,
      valorSeguro: x.seguro,
      cerrarSaldo: x.cerrarSaldo,
      observacion: x.observacion,
      sobrantesAceptados: x.sobrantesAceptados,
      entradas: valorables.flatMap((l) => {
        const costo = v.value.costoEntrada.get(l.clave);
        const linea = x.lineas.find((y) => y.productoId === l.clave);
        if (!costo || !linea) return [];
        return [{ productoId: l.clave, lineaOcId: linea.lineaOcId, aceptadaBase: l.aceptadaBase, costoEntrada: costo.toString(), costoBase: l.costoBase, series: linea.series }];
      }),
      cxp: v.value.total.gt(0)
        ? {
            proveedorId: oc.proveedorId,
            numero: x.facturaNumero,
            fechaEmision: x.fecha,
            fechaVencimiento: pago.vencimiento,
            subtotal: v.value.subtotal.toString(),
            impuestos: v.value.impuestos.toString(),
            total: v.value.total.toString(),
            prontoPagoPct: pago.prontoPagoPct,
            prontoPagoHasta: pago.prontoPagoHasta,
          }
        : null,
    });
  }
}

const pendiente = (l: LineaOcParaRecepcion) => {
  const p = dec(l.cantidadBase).minus(dec(l.recibidaBase));
  return (p.isNegative() ? dec(0) : p).toString();
};

function resumen(f: FilaRecepcionResumen, ciega: boolean): RecepcionResumen {
  const { sucursalId: _s, total, discrepancias, ...base } = f;
  return ciega ? base : { ...base, total, discrepancias };
}