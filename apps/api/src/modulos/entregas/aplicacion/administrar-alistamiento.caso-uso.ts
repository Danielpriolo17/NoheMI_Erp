import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  type AlistamientoFinalizado, AlcanceConteo, type FiltroAlistamientoValidado, type FinalizacionAlistamientoValidada, type ListaAlistamiento, type OrdenAlistamientoDetalle,
} from '@nohemi/contracts';
import { type AsyncResult, type DomainError, domainError, err, ok } from '@nohemi/domain-core';
import { RELOJ, type Reloj } from '../../../comun/tiempo/reloj';
import { ENTORNO, type Entorno } from '../../../config/entorno';
import { AUDITORIA, type RegistroAuditoria } from '../../auditoria/auditoria.puerto';
import { type SesionUsuario, tienePermiso } from '../../identidad/dominio/sesion';
import { AdministrarConteos } from '../../inventario/aplicacion/administrar-conteos.caso-uso';
import { cerrarAlistamiento, codigoSalida } from '../dominio/entregas';
import { ENTREGAS, type EntregasRepositorio, type OrdenAlistamientoBruta } from './puertos';

const NO_EXISTE = domainError('NO_ENCONTRADO', 'La orden de alistamiento no existe');

/** Alista quien edita despachos y opera la bodega (recibe o traslada): el conductor no alista. */
export const PERMISOS_BODEGA = ['recepcion:crear', 'traslados:crear'] as const;
const puedeAlistar = (s: SesionUsuario) => tienePermiso(s, 'despachos:editar') && PERMISOS_BODEGA.some((p) => tienePermiso(s, p));

/**
 * RF-14 / RF-15 / CB-02 · Pantalla de bodega: el bodeguero toma la orden, alista y cierra con lo que
 * encontró. Lo alistado pasa a la zona de entrega con su orden de salida para portería; si falta
 * mercancía, el SKU se bloquea para la venta, se ordena un conteo urgente y el faltante sigue en
 * custodia del cliente.
 */
@Injectable()
export class AdministrarAlistamiento {
  private readonly log = new Logger(AdministrarAlistamiento.name);

  constructor(
    @Inject(ENTREGAS) private readonly repo: EntregasRepositorio,
    private readonly conteos: AdministrarConteos,
    @Inject(AUDITORIA) private readonly auditoria: RegistroAuditoria,
    @Inject(RELOJ) private readonly reloj: Reloj,
    @Inject(ENTORNO) private readonly entorno: Entorno,
  ) {}

  private alcance = (s: SesionUsuario) => ({ sucursales: s.sucursales.length ? s.sucursales : null });

  private permisos(s: SesionUsuario, o: OrdenAlistamientoBruta) {
    const edita = puedeAlistar(s);
    return {
      tomar: edita && o.estado === 'PENDIENTE',
      // Solo quien la tomó la cierra; gerencia puede cerrar la de un bodeguero que no está
      finalizar: edita && o.estado === 'EN_ALISTAMIENTO' && (o.asignadoAId === s.usuarioId || tienePermiso(s, 'despachos:aprobar')),
    };
  }

  private async visible(s: SesionUsuario, id: string): AsyncResult<OrdenAlistamientoBruta, DomainError> {
    const o = await this.repo.ordenAlistamiento(id);
    if (!o || (s.sucursales.length > 0 && !s.sucursales.includes(o.sucursalId))) return err(NO_EXISTE);
    return ok(o);
  }

  listar(s: SesionUsuario, f: FiltroAlistamientoValidado): Promise<ListaAlistamiento> {
    return this.repo.listarAlistamiento(f, this.alcance(s));
  }

  async detalle(s: SesionUsuario, id: string): AsyncResult<OrdenAlistamientoDetalle, DomainError> {
    const o = await this.visible(s, id);
    if (!o.ok) return o;
    const { sucursalId: _s, bodegaId: _b, asignadoAId: _a, valeId: _v, porAlistar: _p, ...vista } = o.value;
    return ok({ ...vista, permisos: this.permisos(s, o.value) });
  }

  async tomar(s: SesionUsuario, id: string, ip: string): AsyncResult<void, DomainError> {
    const o = await this.visible(s, id);
    if (!o.ok) return o;
    if (!this.permisos(s, o.value).tomar) return err(domainError('TRANSICION_INVALIDA', `La orden ${o.value.numero} ya la tomó ${o.value.asignadoA ?? 'otro bodeguero'}`));
    const r = await this.repo.tomar(id, s.usuarioId, this.reloj.ahora());
    if (!r.ok) return r;
    await this.auditar(s, ip, 'TOMAR_ALISTAMIENTO', o.value, { estado: 'PENDIENTE' }, { estado: 'EN_ALISTAMIENTO' });
    return ok(undefined);
  }

  async finalizar(s: SesionUsuario, id: string, d: FinalizacionAlistamientoValidada, ip: string): AsyncResult<AlistamientoFinalizado, DomainError> {
    const o = await this.visible(s, id);
    if (!o.ok) return o;
    if (!this.permisos(s, o.value).finalizar) {
      return err(domainError(o.value.estado === 'EN_ALISTAMIENTO' ? 'PROHIBIDO' : 'TRANSICION_INVALIDA', o.value.estado === 'EN_ALISTAMIENTO' ? 'La orden la está alistando otro bodeguero' : 'Tome la orden antes de cerrarla'));
    }
    const cierre = cerrarAlistamiento(o.value.porAlistar, d.lineas);
    if (!cierre.ok) return cierre;
    const r = await this.repo.finalizar({
      ordenId: id,
      cierre: cierre.value,
      observaciones: d.observaciones,
      ahora: this.reloj.ahora(),
      codigo: (salidaId, numero) => codigoSalida(this.entorno.CLAVE_CIFRADO_SECRETOS, salidaId, numero),
    });
    if (!r.ok) return r;

    // CB-02: conteo cíclico urgente de lo que no se encontró (el bloqueo ya quedó en la transacción)
    let conteo: string | null = null;
    if (cierre.value.faltantes.length) {
      const alcance = AlcanceConteo.safeParse({ bodegaId: o.value.bodegaId, productoIds: [...new Set(cierre.value.faltantes.map((f) => f.productoId))], urgente: true });
      if (alcance.success) {
        const c = await this.conteos.crear(s, alcance.data, ip).catch((e: Error) => {
          this.log.warn(`No se creó el conteo urgente de ${o.value.numero}: ${e.message}`);
          return null;
        });
        if (c?.ok) conteo = c.value.numero;
      }
    }
    await this.auditar(s, ip, cierre.value.faltantes.length ? 'ALISTAMIENTO_CON_FALTANTE' : 'FINALIZAR_ALISTAMIENTO', o.value, { estado: 'EN_ALISTAMIENTO' }, {
      estado: cierre.value.estado,
      salida: r.value.salida?.numero ?? null,
      faltantes: cierre.value.faltantes.map((f) => `${f.sku}: ${f.faltante}`),
      conteo,
    });
    return ok({
      estado: cierre.value.estado,
      salida: r.value.salida,
      faltantes: cierre.value.faltantes.map((f) => ({ sku: f.sku, faltante: f.faltante })),
      conteo,
      esperaDespacho: r.value.esperaDespacho,
    });
  }

  private auditar(s: SesionUsuario, ip: string, accion: string, o: OrdenAlistamientoBruta, anterior: Record<string, unknown>, nuevo: Record<string, unknown>) {
    return this.auditoria.registrar({
      modulo: 'DESPACHOS',
      accion,
      entidad: 'orden_alistamiento',
      entidadId: o.id,
      documento: o.numero,
      usuarioId: s.usuarioId,
      terminalId: s.terminal?.id ?? null,
      ip,
      valorAnterior: anterior,
      valorNuevo: nuevo,
    });
  }
}