import { Inject, Injectable } from '@nestjs/common';
import type { EdicionCategoriaValidada, EdicionMarca, NuevaCategoriaValidada, NuevaMarca, NuevaUnidad } from '@nohemi/contracts';
import { type AsyncResult, type DomainError, domainError, err, ok } from '@nohemi/domain-core';
import type { z } from 'zod';
import { AUDITORIA, type RegistroAuditoria } from '../../auditoria/auditoria.puerto';
import type { SesionUsuario } from '../../identidad/dominio/sesion';
import { validarUbicacionCategoria } from '../dominio/catalogo';
import { MAESTROS, type MaestrosRepositorio } from './puertos';

/** La edición de alcance PROPIO (bodeguero) cubre solo datos logísticos del producto, no los maestros. */
const soloLogistica = (s: SesionUsuario) => s.permisos['catalogo:editar'] === 'PROPIO';
const PROHIBIDO_MAESTROS = domainError('PROHIBIDO', 'Su rol solo puede modificar datos logísticos de los productos (códigos de barras, peso y volumen)');

/** RF-05 · Marcas, árbol de categorías (con parámetros de merma, margen y conteo) y unidades. */
@Injectable()
export class AdministrarMaestros {
  constructor(
    @Inject(MAESTROS) private readonly repo: MaestrosRepositorio,
    @Inject(AUDITORIA) private readonly auditoria: RegistroAuditoria,
  ) {}

  async crearMarca(s: SesionUsuario, d: NuevaMarca, ip: string): AsyncResult<{ id: string }, DomainError> {
    if (await this.repo.existeMarca(d.nombre)) return err(domainError('DUPLICADO', `Ya existe la marca ${d.nombre}`));
    const r = await this.repo.crearMarca(d.nombre);
    await this.auditar(s, ip, 'CREAR', 'marca', r.id, d);
    return ok(r);
  }

  async editarMarca(s: SesionUsuario, id: string, d: EdicionMarca, ip: string): AsyncResult<void, DomainError> {
    if (soloLogistica(s)) return err(PROHIBIDO_MAESTROS);
    if (await this.repo.existeMarca(d.nombre, id)) return err(domainError('DUPLICADO', `Ya existe la marca ${d.nombre}`));
    if (!(await this.repo.actualizarMarca(id, d.nombre, d.estado))) return err(domainError('NO_ENCONTRADO', 'La marca no existe'));
    await this.auditar(s, ip, 'EDITAR', 'marca', id, d);
    return ok(undefined);
  }

  async crearCategoria(s: SesionUsuario, d: NuevaCategoriaValidada, ip: string): AsyncResult<{ id: string }, DomainError> {
    if (await this.repo.existeCategoria(d.codigo)) return err(domainError('DUPLICADO', `Ya existe una categoría con el código ${d.codigo}`));
    const nodos = await this.nodos();
    const ubicacion = validarUbicacionCategoria(d.padreId, nodos, null);
    if (!ubicacion.ok) return ubicacion;
    const { codigo, ...datos } = d;
    const r = await this.repo.crearCategoria(codigo, datos);
    await this.auditar(s, ip, 'CREAR', 'categoria', r.id, d);
    return ok(r);
  }

  async editarCategoria(s: SesionUsuario, id: string, d: EdicionCategoriaValidada, ip: string): AsyncResult<void, DomainError> {
    if (soloLogistica(s)) return err(PROHIBIDO_MAESTROS);
    const categorias = await this.repo.listarCategorias();
    const actual = categorias.find((c) => c.id === id);
    if (!actual) return err(domainError('NO_ENCONTRADO', 'La categoría no existe'));
    const ubicacion = validarUbicacionCategoria(d.padreId, await this.nodos(), id);
    if (!ubicacion.ok) return ubicacion;
    if (d.estado === 'INACTIVO' && actual.estado === 'ACTIVO') {
      if (actual.productosActivos > 0) {
        return err(domainError('VALIDACION', `La categoría tiene ${actual.productosActivos} productos activos: muévalos o inactívelos primero`));
      }
      if (categorias.some((c) => c.padreId === id && c.estado === 'ACTIVO')) {
        return err(domainError('VALIDACION', 'La categoría tiene subcategorías activas: inactívelas primero'));
      }
    }
    await this.repo.actualizarCategoria(id, d);
    await this.auditar(s, ip, 'EDITAR', 'categoria', id, d);
    return ok(undefined);
  }

  async crearUnidad(s: SesionUsuario, d: z.output<typeof NuevaUnidad>, ip: string): AsyncResult<{ id: string }, DomainError> {
    if (await this.repo.existeUnidad(d.codigo)) return err(domainError('DUPLICADO', `Ya existe la unidad ${d.codigo}`));
    const r = await this.repo.crearUnidad(d);
    await this.auditar(s, ip, 'CREAR', 'unidad_medida', r.id, d);
    return ok(r);
  }

  private async nodos() {
    return (await this.repo.listarCategorias()).map((c) => ({ id: c.id, nombre: c.nombre, padreId: c.padreId, activa: c.estado === 'ACTIVO' }));
  }

  private auditar(s: SesionUsuario, ip: string, accion: string, entidad: string, id: string, valor: object): Promise<void> {
    return this.auditoria.registrar({ modulo: 'CATALOGO', accion, entidad, entidadId: id, usuarioId: s.usuarioId, terminalId: s.terminal?.id ?? null, ip, valorNuevo: { ...valor } });
  }
}