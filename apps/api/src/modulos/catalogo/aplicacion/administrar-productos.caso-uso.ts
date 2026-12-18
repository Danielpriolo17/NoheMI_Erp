import { Inject, Injectable } from '@nestjs/common';
import type { EdicionProductoValidada, NuevoProductoValidado, PresentacionEntrada } from '@nohemi/contracts';
import { type AsyncResult, type DomainError, domainError, err, ok } from '@nohemi/domain-core';
import { AUDITORIA, type RegistroAuditoria } from '../../auditoria/auditoria.puerto';
import type { SesionUsuario } from '../../identidad/dominio/sesion';
import {
  type ComponenteSolicitado, type PresentacionEntradaNormalizada, type VistaEditable, camposComercialesModificados, logisticaKit, planificarPresentaciones,
  validarInactivacion, validarKit, validarProducto,
} from '../dominio/catalogo';
import { type DatosProducto, type FilaProductoDetalle, PRODUCTOS, type ProductosRepositorio } from './puertos';

type Entrada = Pick<NuevoProductoValidado, keyof DatosProducto | 'presentaciones' | 'componentes'>;

/** Firma comparable de una composición: el orden de los componentes no importa. */
const firmaComposicion = (c: readonly ComponenteSolicitado[]) =>
  c.map((x) => `${x.productoId}:${Number(x.cantidad)}`).sort().join(';');

const normalizar = (p: Required<Pick<PresentacionEntrada, 'unidadId' | 'factor' | 'esCompra' | 'esVenta' | 'predeterminadaVenta'>> & { id?: string | undefined; estado: 'ACTIVO' | 'INACTIVO'; codigos: string[] }): PresentacionEntradaNormalizada => ({
  ...(p.id ? { id: p.id } : {}),
  unidadId: p.unidadId,
  factor: p.factor,
  esCompra: p.esCompra,
  esVenta: p.esVenta,
  predeterminadaVenta: p.predeterminadaVenta,
  estado: p.estado,
  codigos: p.codigos,
});

const datosDe = (d: Entrada): DatosProducto => ({
  nombre: d.nombre,
  descripcion: d.descripcion,
  referenciaFabricante: d.referenciaFabricante,
  marcaId: d.marcaId,
  categoriaId: d.categoriaId,
  impuestoId: d.impuestoId,
  atributos: d.atributos,
  controlaSerie: d.controlaSerie,
  garantiaDias: d.garantiaDias,
  pesoKgBase: d.pesoKgBase,
  volumenM3Base: d.volumenM3Base,
});

const vista = (d: Omit<VistaEditable, 'presentaciones'>, presentaciones: VistaEditable['presentaciones']): VistaEditable => ({ ...d, presentaciones });

const vistaDeDetalle = (a: FilaProductoDetalle): VistaEditable =>
  vista(
    {
      nombre: a.nombre,
      descripcion: a.descripcion,
      referenciaFabricante: a.referenciaFabricante,
      marcaId: a.marca?.id ?? null,
      categoriaId: a.categoria.id,
      impuestoId: a.impuesto?.id ?? null,
      atributos: a.atributos,
      controlaSerie: a.controlaSerie,
      garantiaDias: a.garantiaDias,
      estado: a.estado,
    },
    a.presentaciones.map((p) => ({ id: p.id, unidadId: p.unidad.id, factor: p.factor, esCompra: p.esCompra, esVenta: p.esVenta, predeterminadaVenta: p.predeterminadaVenta, estado: p.estado })),
  );

/** RF-05 / RF-06 · Alta y edición de la ficha de producto con presentaciones y códigos. */
@Injectable()
export class AdministrarProductos {
  constructor(
    @Inject(PRODUCTOS) private readonly repo: ProductosRepositorio,
    @Inject(AUDITORIA) private readonly auditoria: RegistroAuditoria,
  ) {}

  async crear(s: SesionUsuario, d: NuevoProductoValidado, ip: string): AsyncResult<{ id: string }, DomainError> {
    if (await this.repo.existeSku(d.sku)) return err(domainError('DUPLICADO', `Ya existe un producto con el SKU ${d.sku}`));
    const presentaciones = d.presentaciones.map(normalizar);
    const valido = await this.validar(d, presentaciones, d.sku, null);
    if (!valido.ok) return valido;
    const kit = await this.validarKit(d.esKit, d, d.unidadBaseId, null);
    if (!kit.ok) return kit;
    const datos = { ...datosDe(d), ...kit.value };
    const r = await this.repo.crear(d.sku, d.unidadBaseId, d.esKit, datos, presentaciones, d.componentes);
    await this.auditar(s, ip, 'CREAR', r.id, null, {
      sku: d.sku,
      ...datos,
      presentaciones: presentaciones.length,
      ...(d.esKit ? { esKit: true, componentes: d.componentes } : {}),
    });
    return ok(r);
  }

  async editar(s: SesionUsuario, id: string, d: EdicionProductoValidada, ip: string): AsyncResult<void, DomainError> {
    const actual = await this.repo.detalle(id);
    if (!actual) return err(domainError('NO_ENCONTRADO', 'El producto no existe'));
    if (actual.version !== d.version) return err(domainError('VERSION_DESACTUALIZADA', 'Otro usuario modificó el producto: recargue la ficha y vuelva a aplicar sus cambios'));

    const presentaciones = d.presentaciones.map(normalizar);
    const nuevo = vista({ ...datosDe(d), estado: d.estado }, presentaciones);
    const componentesActuales = actual.componentes.map((c) => ({ productoId: c.producto.id, cantidad: c.cantidad }));
    const cambiaComposicion = actual.esKit && firmaComposicion(componentesActuales) !== firmaComposicion(d.componentes);
    const comerciales = [...camposComercialesModificados(vistaDeDetalle(actual), nuevo), ...(cambiaComposicion ? ['componentes del kit'] : [])];
    if (s.permisos['catalogo:editar'] === 'PROPIO' && comerciales.length > 0) {
      return err(domainError('PROHIBIDO', `Su rol solo puede modificar códigos de barras, peso y volumen. Revierta: ${comerciales.join(', ')}`));
    }

    const plan = planificarPresentaciones(await this.repo.presentacionesActuales(id), presentaciones);
    if (!plan.ok) return plan;
    const valido = await this.validar(d, presentaciones, null, id);
    if (!valido.ok) return valido;
    const inactivacion = validarInactivacion(actual.estado, d.estado, actual.usadoEnKits);
    if (!inactivacion.ok) return inactivacion;
    const kit = await this.validarKit(actual.esKit, d, actual.unidadBase.id, id);
    if (!kit.ok) return kit;

    const r = await this.repo.guardarEdicion(
      id,
      d.version,
      { ...datosDe(d), ...kit.value, estado: d.estado },
      presentaciones,
      plan.value,
      actual.esKit ? d.componentes : null,
    );
    if (r === 'conflicto') return err(domainError('VERSION_DESACTUALIZADA', 'Otro usuario modificó el producto: recargue la ficha y vuelva a aplicar sus cambios'));
    await this.auditar(s, ip, 'EDITAR', id, { version: actual.version }, {
      cambios: comerciales,
      codigosNuevos: plan.value.codigosCrear.map((c) => c.codigo),
      codigosQuitados: plan.value.codigosEliminar,
      pesoKgBase: kit.value.pesoKgBase ?? d.pesoKgBase,
      volumenM3Base: kit.value.volumenM3Base ?? d.volumenM3Base,
      ...(cambiaComposicion ? { componentesAntes: componentesActuales, componentes: d.componentes } : {}),
    });
    return ok(undefined);
  }

  /**
   * RF-07 · Valida la composición; en un kit, peso y volumen se calculan de sus
   * componentes (devuelve {} si no es kit, para conservar los datos enviados).
   */
  private async validarKit(
    esKit: boolean,
    d: Entrada,
    unidadBaseId: string,
    kitId: string | null,
  ): AsyncResult<{ pesoKgBase?: string; volumenM3Base?: string }, DomainError> {
    if (!esKit && d.componentes.length === 0) return ok({});
    const ctx = await this.repo.contextoKit({ componenteIds: d.componentes.map((c) => c.productoId), unidadBaseId, kitId });
    const r = validarKit(esKit, d, ctx);
    if (!r.ok) return r;
    return ok(logisticaKit(d.componentes, ctx));
  }

  private async validar(d: Entrada, presentaciones: readonly PresentacionEntradaNormalizada[], sku: string | null, productoId: string | null) {
    const ctx = await this.repo.contexto({
      categoriaId: d.categoriaId,
      marcaId: d.marcaId,
      impuestoId: d.impuestoId,
      unidadIds: presentaciones.map((p) => p.unidadId),
      codigos: presentaciones.flatMap((p) => p.codigos),
      sku,
      productoId,
    });
    return validarProducto({ presentaciones, controlaSerie: d.controlaSerie }, ctx);
  }

  private auditar(s: SesionUsuario, ip: string, accion: string, id: string, anterior: Record<string, unknown> | null, nuevo: Record<string, unknown>): Promise<void> {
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