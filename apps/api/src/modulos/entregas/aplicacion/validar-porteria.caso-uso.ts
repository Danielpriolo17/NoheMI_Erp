import { Inject, Injectable } from '@nestjs/common';
import type { ComprobanteSalida, SalidaAutorizada, VistaPorteria } from '@nohemi/contracts';
import { type AsyncResult, type DomainError, domainError, err, ok } from '@nohemi/domain-core';
import { RELOJ, type Reloj } from '../../../comun/tiempo/reloj';
import { ENTORNO, type Entorno } from '../../../config/entorno';
import { AUDITORIA, type RegistroAuditoria } from '../../auditoria/auditoria.puerto';
import type { SesionUsuario } from '../../identidad/dominio/sesion';
import { codigoSalida, hashCodigo, motivoPorteria } from '../dominio/entregas';
import { ENTREGAS, type EntregasRepositorio, type SalidaBruta } from './puertos';

export const QR_SALIDA = Symbol('QR_SALIDA');
export interface GeneradorQrSalida {
  generar(contenido: string): Promise<string>;
}

/**
 * CB-07 (barrera 3) · Portería escanea el QR de la orden de salida: ve qué debe salir contra la
 * factura y la libera una única vez. Un reescaneo queda en la bitácora como alerta. Quien cobró la
 * factura no puede liberarla. Un domicilio sale en el vehículo de su ruta con el cargue confirmado;
 * con su última entrega validada, la ruta queda en camino (RF-16).
 */
@Injectable()
export class ValidarPorteria {
  constructor(
    @Inject(ENTREGAS) private readonly repo: EntregasRepositorio,
    @Inject(QR_SALIDA) private readonly qr: GeneradorQrSalida,
    @Inject(AUDITORIA) private readonly auditoria: RegistroAuditoria,
    @Inject(RELOJ) private readonly reloj: Reloj,
    @Inject(ENTORNO) private readonly entorno: Entorno,
  ) {}

  private vista({ sucursalId: _s, cajeroId: _c, ...v }: SalidaBruta) {
    return v;
  }

  private async porCodigo(s: SesionUsuario, codigo: string): AsyncResult<SalidaBruta, DomainError> {
    const salida = await this.repo.salidaPorHash(hashCodigo(codigo));
    if (!salida || (s.sucursales.length > 0 && !s.sucursales.includes(salida.sucursalId))) {
      return err(domainError('NO_ENCONTRADO', 'El código no corresponde a ninguna orden de salida de esta sede'));
    }
    return ok(salida);
  }

  /** El comprobante que se imprime para el cliente; el QR solo mientras la mercancía no ha salido. */
  async comprobante(s: SesionUsuario, id: string): AsyncResult<ComprobanteSalida, DomainError> {
    const salida = await this.repo.salida(id);
    if (!salida || (s.sucursales.length > 0 && !s.sucursales.includes(salida.sucursalId))) return err(domainError('NO_ENCONTRADO', 'La orden de salida no existe'));
    const vigente = salida.estado === 'CARGADO' && !salida.porteria && salida.tipo !== 'DOMICILIO';
    const codigo = vigente ? codigoSalida(this.entorno.CLAVE_CIFRADO_SECRETOS, salida.id, salida.numero) : null;
    return ok({ ...this.vista(salida), codigo, qr: codigo ? await this.qr.generar(codigo) : null });
  }

  async consultar(s: SesionUsuario, codigo: string, ip: string): AsyncResult<VistaPorteria, DomainError> {
    const r = await this.porCodigo(s, codigo);
    if (!r.ok) return r;
    const motivo = motivoPorteria(r.value);
    if (r.value.porteria) await this.alertaReescaneo(s, r.value, ip);
    return ok({ salida: this.vista(r.value), puedeAutorizar: motivo === null && r.value.cajeroId !== s.usuarioId, motivo: motivo ?? (r.value.cajeroId === s.usuarioId ? 'Usted cobró esta factura: otra persona debe liberar la salida' : null) });
  }

  async autorizar(s: SesionUsuario, codigo: string, ip: string): AsyncResult<SalidaAutorizada, DomainError> {
    const r = await this.porCodigo(s, codigo);
    if (!r.ok) return r;
    const motivo = motivoPorteria(r.value);
    if (motivo) {
      if (r.value.porteria) await this.alertaReescaneo(s, r.value, ip);
      return err(domainError(r.value.porteria ? 'QR_UTILIZADO' : 'TRANSICION_INVALIDA', motivo));
    }
    if (r.value.cajeroId === s.usuarioId) return err(domainError('SOD', 'Quien cobró la factura no puede liberar la salida en portería'));
    const a = await this.repo.autorizarSalida(r.value.id, s.usuarioId, this.reloj.ahora());
    if (!a.ok) return a;
    await this.auditoria.registrar({
      modulo: 'DESPACHOS',
      accion: 'SALIDA_PORTERIA',
      entidad: 'orden_salida',
      entidadId: r.value.id,
      documento: r.value.numero,
      usuarioId: s.usuarioId,
      terminalId: s.terminal?.id ?? null,
      ip,
      valorAnterior: { estado: 'CARGADO' },
      valorNuevo: {
        estado: r.value.tipo === 'DOMICILIO' ? 'EN_RUTA' : 'ENTREGADO',
        factura: r.value.factura.documento,
        ruta: a.value.ruta?.numero ?? null,
        rutaEnCamino: a.value.ruta?.enRuta ?? null,
        lineas: r.value.lineas.map((l) => `${l.sku}: ${l.cantidadBase}`),
      },
    });
    return ok(a.value);
  }

  private alertaReescaneo(s: SesionUsuario, salida: SalidaBruta, ip: string) {
    return this.auditoria.registrar({
      modulo: 'DESPACHOS',
      accion: 'REESCANEO_PORTERIA',
      entidad: 'orden_salida',
      entidadId: salida.id,
      documento: salida.numero,
      usuarioId: s.usuarioId,
      terminalId: s.terminal?.id ?? null,
      ip,
      valorAnterior: { salioEn: salida.porteria?.en ?? null, liberadaPor: salida.porteria?.por ?? null },
      valorNuevo: { alerta: 'Intento de usar de nuevo una orden de salida ya utilizada (CB-07)' },
    });
  }
}