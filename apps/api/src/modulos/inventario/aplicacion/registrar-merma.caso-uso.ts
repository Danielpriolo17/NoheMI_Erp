import { Inject, Injectable } from '@nestjs/common';
import type { ControlMermas, NuevaMermaValidada, ResultadoMerma } from '@nohemi/contracts';
import { type AsyncResult, type DomainError, CIEN, dec, domainError, err, ok } from '@nohemi/domain-core';
import { RELOJ, type Reloj } from '../../../comun/tiempo/reloj';
import { ENTORNO, type Entorno } from '../../../config/entorno';
import { AUDITORIA, type RegistroAuditoria } from '../../auditoria/auditoria.puerto';
import type { SesionUsuario } from '../../identidad/dominio/sesion';
import { fechaContable } from '../dominio/fecha';
import { periodoDe, validarMerma } from '../dominio/merma';
import { CONSULTAS_INVENTARIO, type ConsultasInventario, MERMAS, type MermasRepositorio } from './puertos';

const operaSucursal = (s: SesionUsuario, sucursalId: string) => s.sucursales.length === 0 || s.sucursales.includes(sucursalId);
const porcentaje = (merma: string, salidas: string) =>
  dec(salidas).gt(0) ? dec(merma).div(dec(salidas)).times(CIEN).toDecimalPlaces(2).toString() : dec(merma).gt(0) ? '100' : '0';

/**
 * CB-05 / RF-06 · Merma técnica de corte y apertura de empaques: se aplica al Kardex de
 * inmediato dentro del tope mensual de la categoría. Si lo supera, no se registra, el SKU
 * queda bloqueado para mermas automáticas en el mes y se abre una alerta para auditoría.
 */
@Injectable()
export class RegistrarMerma {
  constructor(
    @Inject(MERMAS) private readonly repo: MermasRepositorio,
    @Inject(CONSULTAS_INVENTARIO) private readonly consultas: ConsultasInventario,
    @Inject(AUDITORIA) private readonly auditoria: RegistroAuditoria,
    @Inject(RELOJ) private readonly reloj: Reloj,
    @Inject(ENTORNO) private readonly entorno: Entorno,
  ) {}

  async registrar(s: SesionUsuario, d: NuevaMermaValidada, ip: string): AsyncResult<ResultadoMerma, DomainError> {
    const bodega = await this.consultas.bodega(d.bodegaId);
    if (!bodega) return err(domainError('NO_ENCONTRADO', 'La bodega no existe o está inactiva'));
    if (bodega.esVirtual) return err(domainError('VALIDACION', 'Las bodegas virtuales no registran mermas'));
    if (!operaSucursal(s, bodega.sucursalId)) return err(domainError('PROHIBIDO', 'No opera la sucursal de esa bodega'));

    const ahora = this.reloj.ahora();
    const fecha = fechaContable(ahora, this.entorno.ZONA_HORARIA);
    const periodo = periodoDe(fecha);
    const ctx = await this.repo.contexto(d.productoId, d.origen === 'APERTURA_EMPAQUE' ? (d.presentacionAbiertaId ?? null) : null, periodo);
    if (!ctx) return err(domainError('NO_ENCONTRADO', 'El producto no existe'));

    const auditar = (accion: string, valor: Record<string, unknown>, documento: string | null = null) =>
      this.auditoria.registrar({
        modulo: 'INVENTARIO',
        accion,
        entidad: 'producto',
        entidadId: d.productoId,
        documento,
        usuarioId: s.usuarioId,
        terminalId: s.terminal?.id ?? null,
        ip,
        valorAnterior: null,
        valorNuevo: { bodega: bodega.codigo, ...valor },
      });
    const excedida = async (error: DomainError) => {
      await this.repo.notificarExceso({
        productoId: d.productoId,
        periodo,
        sucursalId: bodega.sucursalId,
        usuarioId: s.usuarioId,
        detalle: { sku: ctx.producto.sku, bodega: bodega.codigo, cantidad: d.cantidad, origen: d.origen, topePct: ctx.producto.topePct, periodo, mensaje: error.mensaje },
      });
      await auditar('MERMA_EXCEDIDA', { cantidad: d.cantidad, topePct: ctx.producto.topePct, periodo });
      return err(domainError('MERMA_EXCEDIDA', `${error.mensaje}. No se registró: el SKU queda bloqueado para mermas este mes y se notificó a auditoría.`, error.detalle));
    };

    const v = validarMerma({ origen: d.origen, cantidad: d.cantidad, empaquesAbiertos: d.empaquesAbiertos ?? null }, { ...ctx.producto, empaque: ctx.empaque, acumulado: ctx.acumulado }, d.observacion || null);
    if (!v.ok) return v.error.codigo === 'MERMA_EXCEDIDA' ? excedida(v.error) : v;

    if (v.value.cantidad === null) {
      // Apertura sin merma: las unidades base no cambian; queda la constancia
      await auditar('APERTURA_EMPAQUE', { detalle: v.value.justificacion });
      return ok({ ajuste: null, porcentajeMes: null, topePct: ctx.producto.topePct });
    }

    const r = await this.repo.registrar({
      bodegaId: d.bodegaId,
      productoId: d.productoId,
      cantidad: v.value.cantidad,
      justificacion: v.value.justificacion,
      usuarioId: s.usuarioId,
      terminalId: s.terminal?.id ?? null,
      fechaContable: fecha,
      ahora,
    });
    // Defensa en profundidad: el trigger nh_kardex_merma también puede rechazarla (carrera entre usuarios)
    if (!r.ok) return r.error.codigo === 'MERMA_EXCEDIDA' ? excedida(r.error) : r;
    await auditar(d.origen === 'CORTE' ? 'MERMA_CORTE' : 'APERTURA_EMPAQUE', { cantidad: v.value.cantidad, detalle: v.value.justificacion }, r.value.numero);
    const acumulado = await this.repo.acumulado(d.productoId, periodo);
    return ok({ ajuste: r.value, porcentajeMes: porcentaje(acumulado.merma, acumulado.salidas), topePct: ctx.producto.topePct });
  }

  /** Control mensual por SKU (auditoría): merma acumulada frente al tope de su categoría. */
  async control(periodo: number | undefined, soloExcedidas: boolean): Promise<ControlMermas> {
    const p = periodo ?? periodoDe(fechaContable(this.reloj.ahora(), this.entorno.ZONA_HORARIA));
    const filas = await this.repo.control(p, soloExcedidas);
    return { periodo: p, elementos: filas.map((f) => ({ ...f, porcentaje: porcentaje(f.merma, f.salidas) })) };
  }
}