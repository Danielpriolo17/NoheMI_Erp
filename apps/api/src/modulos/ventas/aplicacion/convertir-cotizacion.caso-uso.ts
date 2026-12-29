import { Inject, Injectable } from '@nestjs/common';
import type { ConversionCotizacionValidada, PreventaCreada, VistaConversion } from '@nohemi/contracts';
import { type AsyncResult, type DomainError, dec, domainError, err, ok } from '@nohemi/domain-core';
import { RELOJ, type Reloj } from '../../../comun/tiempo/reloj';
import { ENTORNO, type Entorno } from '../../../config/entorno';
import { AUDITORIA, type RegistroAuditoria } from '../../auditoria/auditoria.puerto';
import { fechaLocal } from '../../fiscal/dominio/numeracion';
import type { SesionUsuario } from '../../identidad/dominio/sesion';
import { conIva, estadoTrasConversion, estadoVista, importeLinea, permisosCotizacion, planConversion } from '../dominio/cotizaciones';
import { totalesPreventa } from '../dominio/preventas';
import { AdministrarCotizaciones, bodegaDe, leerParametros } from './administrar-cotizaciones.caso-uso';
import { LiquidarPrecios } from './liquidar-precios.caso-uso';
import { COTIZACIONES, type CotizacionRef, type CotizacionesRepositorio, type LineaPreventaGuardar } from './puertos-cotizaciones';

const clave = (productoId: string, bodegaId: string) => `${productoId}|${bodegaId}`;

/**
 * RF-13 · Conversión total o parcial de una cotización a preventa en un solo paso. Mientras está
 * vigente se respetan los precios cotizados; vencida, el sistema obliga a liquidar con los precios
 * de hoy antes de llevarla a caja. Lo reservado para las unidades convertidas vuelve al disponible:
 * la preventa se cobra (y descuenta inventario) en el POS.
 */
@Injectable()
export class ConvertirCotizacion {
  constructor(
    @Inject(COTIZACIONES) private readonly repo: CotizacionesRepositorio,
    private readonly cotizaciones: AdministrarCotizaciones,
    private readonly liquidador: LiquidarPrecios,
    @Inject(AUDITORIA) private readonly auditoria: RegistroAuditoria,
    @Inject(RELOJ) private readonly reloj: Reloj,
    @Inject(ENTORNO) private readonly entorno: Entorno,
  ) {}

  private async convertible(s: SesionUsuario, id: string): AsyncResult<{ cot: CotizacionRef; vencida: boolean }, DomainError> {
    const c = await this.cotizaciones.visible(s, id);
    if (!c.ok) return c;
    const estado = estadoVista(c.value.estado, c.value.vigenteHasta, fechaLocal(this.reloj.ahora(), this.entorno.ZONA_HORARIA));
    if (!permisosCotizacion(s, { vendedorId: c.value.vendedorId, estado }).convertir) {
      return err(domainError('TRANSICION_INVALIDA', 'Solo se convierte una cotización emitida con unidades pendientes, y solo la suya'));
    }
    return ok({ cot: c.value, vencida: estado === 'VENCIDA' });
  }

  /** Precios de hoy (con IVA y sin IVA) para las cantidades dadas, o el motivo por el que no se pueden vender. */
  private async preciosVigentes(cot: CotizacionRef, lineas: readonly { lineaId: string; cantidad: string }[]) {
    const porId = new Map(cot.lineas.map((l) => [l.id, l]));
    const liq = await this.liquidador.ejecutar({
      listaPrecioId: null,
      clienteId: cot.clienteId,
      lineas: lineas.map((x) => {
        const l = porId.get(x.lineaId);
        return { productoUnidadId: l?.productoUnidadId ?? '', cantidad: x.cantidad, descuentoManualPct: l?.descuentoManualPct ?? '0' };
      }),
    });
    if (!liq.ok) return liq;
    return ok(new Map(liq.value.lineas.map((l, i) => [lineas[i]?.lineaId as string, l])));
  }

  async vista(s: SesionUsuario, id: string): AsyncResult<VistaConversion, DomainError> {
    const c = await this.convertible(s, id);
    if (!c.ok) return c;
    const { cot, vencida } = c.value;
    const [sede] = await this.repo.sedes([cot.sucursalId]);
    const bodegas = sede?.bodegas ?? [];
    const pendientes = cot.lineas.filter((l) => dec(l.cantidadBase).gt(dec(l.convertidaBase)));
    const conBodega = pendientes.map((l) => ({ l, bodegaId: bodegaDe(l.bodegaId, bodegas) }));
    const disponibles = await this.repo.disponibles(conBodega.filter((x) => x.bodegaId).map((x) => ({ productoId: x.l.productoId, bodegaId: x.bodegaId as string })));
    const pendiente = (l: (typeof pendientes)[number]) => dec(l.cantidadBase).minus(dec(l.convertidaBase)).div(dec(l.factor)).toDecimalPlaces(4).toString();
    const vigentes = vencida ? await this.preciosVigentes(cot, pendientes.map((l) => ({ lineaId: l.id, cantidad: pendiente(l) }))) : null;
    if (vigentes && !vigentes.ok) return vigentes;
    const parametros = leerParametros(await this.repo.parametros());
    return ok({
      vencida,
      vigenteHasta: cot.vigenteHasta,
      horasPreventa: parametros.vigenciaPreventaHoras,
      lineas: conBodega.map(({ l, bodegaId }) => {
        const v = vigentes?.value.get(l.id);
        return {
          lineaId: l.id,
          sku: l.sku,
          nombre: l.nombre,
          unidad: l.unidad,
          factor: dec(l.factor).toString(),
          pendiente: pendiente(l),
          pendienteBase: dec(l.cantidadBase).minus(dec(l.convertidaBase)).toString(),
          bodega: { id: bodegaId ?? '', nombre: bodegas.find((b) => b.id === bodegaId)?.nombre ?? 'Sin bodega' },
          disponibleBase: dec(disponibles.get(clave(l.productoId, bodegaId ?? '')) ?? '0').plus(dec(l.reservadaBase)).toString(),
          precioCotizadoConIva: conIva(l.precioUnitario, l.ivaPct),
          precioVigenteConIva: v && !v.error ? v.precioUnitarioConIva : null,
          errorVigente: v?.error?.mensaje ?? null,
        };
      }),
    });
  }

  async convertir(s: SesionUsuario, id: string, d: ConversionCotizacionValidada, ip: string): AsyncResult<PreventaCreada, DomainError> {
    const c = await this.convertible(s, id);
    if (!c.ok) return c;
    const { cot, vencida } = c.value;
    if (vencida && !d.recalcular) {
      return err(domainError('VALIDACION', `La cotización venció el ${cot.vigenteHasta}: recalcule con los precios vigentes antes de llevarla a caja`, { vencida: true }));
    }
    const plan = planConversion(
      cot.lineas.map((l) => ({ id: l.id, sku: l.sku, factor: l.factor, cantidadBase: l.cantidadBase, convertidaBase: l.convertidaBase, reservadaBase: l.reservadaBase })),
      d.lineas,
    );
    if (!plan.ok) return plan;

    const vigentes = vencida ? await this.preciosVigentes(cot, plan.value.map((p) => ({ lineaId: p.lineaId, cantidad: p.cantidad }))) : null;
    if (vigentes && !vigentes.ok) return vigentes;
    const [sede] = await this.repo.sedes([cot.sucursalId]);
    const porId = new Map(cot.lineas.map((l) => [l.id, l]));
    const lineas: LineaPreventaGuardar[] = [];
    for (const p of plan.value) {
      const l = porId.get(p.lineaId);
      if (!l) return err(domainError('VALIDACION', 'Línea inexistente'));
      const bodegaId = bodegaDe(l.bodegaId, sede?.bodegas ?? []);
      if (!bodegaId) return err(domainError('VALIDACION', 'La sede no tiene bodega de mostrador para la preventa'));
      const v = vigentes?.value.get(p.lineaId);
      if (v?.error) return err(domainError(v.error.codigo, `${l.sku}: ${v.error.mensaje}`, { lineaId: l.id }));
      const precioUnitario = v ? v.precioUnitario : l.precioUnitario;
      const ivaPct = v ? v.ivaPct : l.ivaPct;
      const importe = v ? { subtotal: v.subtotal, iva: v.iva, total: v.total } : importeLinea(precioUnitario, p.cantidad, ivaPct);
      lineas.push({
        lineaId: l.id,
        orden: lineas.length + 1,
        productoId: l.productoId,
        productoUnidadId: l.productoUnidadId,
        bodegaId,
        cantidad: p.cantidad,
        cantidadBase: p.cantidadBase,
        precioLista: v ? (v.precioLista ?? l.precioLista) : l.precioLista,
        descuentoVolumenPct: v ? v.descuentoVolumenPct : l.descuentoVolumenPct,
        precioUnitario,
        descuentoPct: v ? v.descuentoManualPct : dec(l.descuentoManualPct).toFixed(2),
        ivaPct,
        ...importe,
        liberarBase: p.liberarBase,
      });
    }
    const { subtotal, impuestos, total } = totalesPreventa(lineas);

    const convertidas = new Map(plan.value.map((p) => [p.lineaId, p.cantidadBase]));
    const nuevoEstado = estadoTrasConversion(
      cot.lineas.map((l) => ({ cantidadBase: l.cantidadBase, convertidaBase: dec(l.convertidaBase).plus(dec(convertidas.get(l.id) ?? '0')).toString() })),
    );
    const parametros = leerParametros(await this.repo.parametros());
    const expiraEn = new Date(this.reloj.ahora().getTime() + parametros.vigenciaPreventaHoras * 3_600_000);
    const r = await this.repo.convertir(
      id,
      { preventa: { vendedorId: s.usuarioId, sucursalId: cot.sucursalId, terminalId: s.terminal?.id ?? null, clienteId: cot.clienteId, expiraEn, subtotal, impuestos, total }, lineas },
      nuevoEstado,
    );
    if (!r.ok) return r;
    await this.auditoria.registrar({
      modulo: 'VENTAS',
      accion: 'CONVERTIR_COTIZACION',
      entidad: 'cotizacion',
      entidadId: id,
      documento: cot.numero,
      usuarioId: s.usuarioId,
      terminalId: s.terminal?.id ?? null,
      ip,
      valorAnterior: { estado: cot.estado },
      valorNuevo: { estado: nuevoEstado, preventa: r.value.codigoTicket, total, recalculada: vencida, lineas: lineas.length },
    });
    return ok({ id: r.value.id, codigoTicket: r.value.codigoTicket, expiraEn: expiraEn.toISOString(), total, recalculada: vencida });
  }
}