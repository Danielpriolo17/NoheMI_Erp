import { Inject, Injectable } from '@nestjs/common';
import type { NuevaRelacion, TipoRelacion } from '@nohemi/contracts';
import { type AsyncResult, type DomainError, domainError, err, ok } from '@nohemi/domain-core';
import { AUDITORIA, type RegistroAuditoria } from '../../auditoria/auditoria.puerto';
import type { SesionUsuario } from '../../identidad/dominio/sesion';
import { validarNuevaRelacion, validarOrdenRelaciones } from '../dominio/catalogo';
import { RELACIONES, type RelacionesRepositorio } from './puertos';

/** La edición de alcance PROPIO (bodeguero) cubre solo datos logísticos: no vincula productos. */
const soloLogistica = (s: SesionUsuario) => s.permisos['catalogo:editar'] === 'PROPIO';
const PROHIBIDO = domainError('PROHIBIDO', 'Su rol solo puede modificar datos logísticos de los productos (códigos de barras, peso y volumen)');

/** RF-05 · Vincula sustitutos (recíprocos) y complementarios (en un sentido) con su prioridad. */
@Injectable()
export class AdministrarRelaciones {
  constructor(
    @Inject(RELACIONES) private readonly repo: RelacionesRepositorio,
    @Inject(AUDITORIA) private readonly auditoria: RegistroAuditoria,
  ) {}

  async agregar(s: SesionUsuario, productoId: string, d: NuevaRelacion, ip: string): AsyncResult<void, DomainError> {
    if (soloLogistica(s)) return err(PROHIBIDO);
    const origen = await this.repo.producto(productoId);
    if (!origen) return err(domainError('NO_ENCONTRADO', 'El producto no existe'));
    const [destino, actuales, sustitutosDelDestino] = await Promise.all([
      this.repo.producto(d.relacionadoId),
      this.repo.actuales(productoId),
      this.repo.contarSustitutos(d.relacionadoId),
    ]);
    const valido = validarNuevaRelacion(productoId, destino, d.tipo, actuales, sustitutosDelDestino);
    if (!valido.ok) return valido;
    await this.repo.agregar(productoId, d.relacionadoId, d.tipo);
    await this.auditar(s, ip, 'VINCULAR', productoId, null, { tipo: d.tipo, relacionado: destino?.sku, reciproco: d.tipo === 'SUSTITUTO' });
    return ok(undefined);
  }

  async quitar(s: SesionUsuario, productoId: string, tipo: TipoRelacion, relacionadoId: string, ip: string): AsyncResult<void, DomainError> {
    if (soloLogistica(s)) return err(PROHIBIDO);
    if (!(await this.repo.quitar(productoId, relacionadoId, tipo))) return err(domainError('NO_ENCONTRADO', 'Ese vínculo no existe'));
    await this.auditar(s, ip, 'DESVINCULAR', productoId, { tipo, relacionadoId }, null);
    return ok(undefined);
  }

  async ordenar(s: SesionUsuario, productoId: string, tipo: TipoRelacion, ids: readonly string[], ip: string): AsyncResult<void, DomainError> {
    if (soloLogistica(s)) return err(PROHIBIDO);
    const actuales = await this.repo.actuales(productoId);
    const valido = validarOrdenRelaciones(actuales[tipo], ids);
    if (!valido.ok) return valido;
    await this.repo.ordenar(productoId, tipo, ids);
    await this.auditar(s, ip, 'ORDENAR_VINCULOS', productoId, { tipo, ids: actuales[tipo] }, { tipo, ids });
    return ok(undefined);
  }

  private auditar(s: SesionUsuario, ip: string, accion: string, id: string, anterior: Record<string, unknown> | null, nuevo: Record<string, unknown> | null): Promise<void> {
    return this.auditoria.registrar({
      modulo: 'CATALOGO',
      accion,
      entidad: 'producto',
      entidadId: id,
      usuarioId: s.usuarioId,
      terminalId: s.terminal?.id ?? null,
      ip,
      valorAnterior: anterior,
      valorNuevo: nuevo,
    });
  }
}