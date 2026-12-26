import { Inject, Injectable } from '@nestjs/common';
import type {
  AjusteMasivoValidado, CambiosPrecio, EdicionListaPrecioValidada, EscalasDescuento, FiltroPreciosLista, HistorialPrecio, ListaPrecioResumen, NuevaEscalaValidada,
  NuevaListaPrecioValidada, OpcionesListas, PreciosGuardados, PreciosLista, VistaAjusteMasivo,
} from '@nohemi/contracts';
import { type AsyncResult, type DomainError, dec, domainError, err, ok } from '@nohemi/domain-core';
import { AUDITORIA, type RegistroAuditoria } from '../../auditoria/auditoria.puerto';
import { rutasCategorias } from '../../catalogo/dominio/catalogo';
import type { SesionUsuario } from '../../identidad/dominio/sesion';
import { conIva, margenSobreCosto, precioMasivo, precioMinimo } from '../dominio/precios';
import { type OrigenPrecio, PRECIOS, type PreciosRepositorio } from './puertos';

const POR_PAGINA = 40;
const NO_EXISTE = domainError('NO_ENCONTRADO', 'La lista de precios no existe');
const ORIGEN_MASIVO: Readonly<Record<AjusteMasivoValidado['modo'], OrigenPrecio>> = {
  PORCENTAJE: 'AJUSTE_PORCENTAJE',
  COPIA_LISTA: 'COPIA_LISTA',
  POR_MARGEN: 'POR_MARGEN',
};

/**
 * RF-12 · Listas de precios por segmento: precios por presentación de venta (sin IVA), ajustes
 * masivos, descuentos por volumen e historial. Ningún precio queda por debajo del margen mínimo
 * de su categoría sobre el costo promedio. La matriz RBAC lo ubica en «2.1 Costos, márgenes y precios».
 */
@Injectable()
export class AdministrarPrecios {
  constructor(
    @Inject(PRECIOS) private readonly repo: PreciosRepositorio,
    @Inject(AUDITORIA) private readonly auditoria: RegistroAuditoria,
  ) {}

  listas(todas: boolean): Promise<ListaPrecioResumen[]> {
    return this.repo.listas(todas);
  }

  async opciones(): Promise<OpcionesListas> {
    return (await this.repo.listas(false)).map(({ id, codigo, nombre, segmento, predeterminada }) => ({ id, codigo, nombre, segmento, predeterminada }));
  }

  async crear(s: SesionUsuario, d: NuevaListaPrecioValidada, ip: string): AsyncResult<{ id: string }, DomainError> {
    const r = await this.repo.crearLista(d);
    if (r.ok) await this.auditar(s, ip, 'CREAR_LISTA_PRECIOS', r.value.id, null, { codigo: d.codigo, nombre: d.nombre, segmento: d.segmento });
    return r;
  }

  async editar(s: SesionUsuario, id: string, d: EdicionListaPrecioValidada, ip: string): AsyncResult<void, DomainError> {
    const l = await this.repo.lista(id);
    if (!l) return err(NO_EXISTE);
    if (l.predeterminada && d.estado === 'INACTIVO') {
      return err(domainError('VALIDACION', 'La lista predeterminada no se inactiva: elija primero otra como predeterminada', { campo: 'estado' }));
    }
    if (l.activa && d.estado === 'INACTIVO') {
      const clientes = await this.repo.clientesConLista(id);
      if (clientes > 0) {
        return err(domainError('VALIDACION', `La lista está asignada a ${clientes} cliente${clientes === 1 ? '' : 's'} activo${clientes === 1 ? '' : 's'}: asígneles otra antes de inactivarla`, { campo: 'estado' }));
      }
    }
    const r = await this.repo.editarLista(id, d);
    if (r.ok) await this.auditar(s, ip, 'EDITAR_LISTA_PRECIOS', id, { nombre: l.nombre, activa: l.activa }, { nombre: d.nombre, segmento: d.segmento, estado: d.estado });
    return r;
  }

  async hacerPredeterminada(s: SesionUsuario, id: string, ip: string): AsyncResult<void, DomainError> {
    const l = await this.repo.lista(id);
    if (!l) return err(NO_EXISTE);
    if (!l.activa) return err(domainError('VALIDACION', 'Una lista inactiva no puede ser la predeterminada'));
    if (l.predeterminada) return ok(undefined);
    const anterior = await this.repo.predeterminada();
    await this.repo.hacerPredeterminada(id);
    await this.auditar(s, ip, 'LISTA_PREDETERMINADA', id, { lista: anterior?.codigo ?? null }, { lista: l.codigo });
    return ok(undefined);
  }

  /** Precios de la lista con costo, margen y piso (el controlador los oculta según la capacidad). */
  async precios(id: string, f: FiltroPreciosLista & { pagina: number }): AsyncResult<PreciosLista, DomainError> {
    if (!(await this.repo.lista(id))) return err(NO_EXISTE);
    const r = await this.repo.precios(id, f, POR_PAGINA);
    return ok({
      pagina: f.pagina,
      porPagina: POR_PAGINA,
      total: r.total,
      elementos: r.filas.map((fila) => ({
        producto: { id: fila.producto.id, sku: fila.producto.sku, nombre: fila.producto.nombre, categoria: fila.producto.categoria, esKit: fila.producto.esKit, ivaPct: fila.producto.ivaPct, margenMinimoPct: fila.producto.margenMinimoPct },
        presentaciones: fila.presentaciones.map((p) => {
          const minimo = precioMinimo(fila.producto.cpp, p.factor, fila.producto.margenMinimoPct);
          return {
            ...p,
            precioConIva: p.precio === null ? null : conIva(p.precio, fila.producto.ivaPct),
            costo: dec(fila.producto.cpp).times(dec(p.factor)).toDecimalPlaces(6).toString(),
            precioMinimo: minimo,
            margenPct: p.precio === null ? null : margenSobreCosto(p.precio, fila.producto.cpp, p.factor),
            bajoMargen: p.precio !== null && minimo !== null && dec(p.precio).lt(dec(minimo)),
          };
        }),
      })),
    });
  }

  /** Cambios de la grilla: solo presentaciones de venta, nunca por debajo del margen mínimo. */
  async guardar(s: SesionUsuario, id: string, d: CambiosPrecio, ip: string): AsyncResult<PreciosGuardados, DomainError> {
    const l = await this.repo.lista(id);
    if (!l) return err(NO_EXISTE);
    if (!l.activa) return err(domainError('VALIDACION', 'La lista está inactiva: actívela antes de cambiar precios'));
    const pres = await this.repo.presentaciones(d.cambios.map((c) => c.productoUnidadId));
    for (const c of d.cambios) {
      const p = pres.get(c.productoUnidadId);
      if (!p?.vendible) return err(domainError('VALIDACION', 'Una de las presentaciones no está habilitada para la venta'));
      if (c.precio === null) continue;
      const minimo = precioMinimo(p.cpp, p.factor, p.margenMinimoPct);
      if (minimo !== null && dec(c.precio).lt(dec(minimo))) {
        return err(
          domainError('MARGEN_MINIMO', `${p.sku} (${p.unidad}): el precio mínimo es ${dec(minimo).toFixed(2)} sin IVA (margen mínimo ${p.margenMinimoPct} %)`, {
            productoUnidadId: p.productoUnidadId,
          }),
        );
      }
    }
    const actualizados = await this.repo.guardarPrecios(id, d.cambios, 'MANUAL', s.usuarioId);
    await this.auditar(s, ip, 'CAMBIAR_PRECIOS', id, null, { lista: l.codigo, actualizados, retirados: d.cambios.filter((c) => c.precio === null).length });
    return ok({ actualizados });
  }

  private async planMasivo(id: string, d: AjusteMasivoValidado) {
    const l = await this.repo.lista(id);
    if (!l) return err(NO_EXISTE);
    if (!l.activa) return err(domainError('VALIDACION', 'La lista está inactiva'));
    if (d.modo === 'COPIA_LISTA') {
      if (d.origenId === id) return err(domainError('VALIDACION', 'Elija una lista de origen distinta', { campo: 'origenId' }));
      if (!(await this.repo.lista(d.origenId))) return err(domainError('VALIDACION', 'La lista de origen no existe', { campo: 'origenId' }));
    }
    const filas = await this.repo.candidatosMasivos(id, d.categoriaId, d.modo === 'COPIA_LISTA' ? d.origenId : null);
    const cambios: { productoUnidadId: string; precio: string; antes: string | null; fila: (typeof filas)[number] }[] = [];
    let omitidos = 0;
    let bajoMargen = 0;
    for (const f of filas) {
      const nuevo = precioMasivo(f, d);
      if (nuevo === null) {
        omitidos += 1;
        continue;
      }
      const minimo = precioMinimo(f.cpp, f.factor, f.margenMinimoPct);
      if (minimo !== null && dec(nuevo).lt(dec(minimo))) {
        bajoMargen += 1;
        continue;
      }
      if (f.precioActual !== null && dec(nuevo).equals(dec(f.precioActual))) continue;
      cambios.push({ productoUnidadId: f.productoUnidadId, precio: nuevo, antes: f.precioActual, fila: f });
    }
    return ok({ lista: l, cambios, omitidos, bajoMargen });
  }

  async vistaMasiva(id: string, d: AjusteMasivoValidado): AsyncResult<VistaAjusteMasivo, DomainError> {
    const p = await this.planMasivo(id, d);
    if (!p.ok) return p;
    return ok({
      afectados: p.value.cambios.length,
      omitidos: p.value.omitidos,
      bajoMargen: p.value.bajoMargen,
      ejemplos: p.value.cambios.slice(0, 12).map((c) => ({
        sku: c.fila.sku,
        nombre: c.fila.nombre,
        unidad: c.fila.unidad,
        antesConIva: c.antes === null ? null : conIva(c.antes, c.fila.ivaPct),
        despuesConIva: conIva(c.precio, c.fila.ivaPct),
      })),
    });
  }

  async aplicarMasivo(s: SesionUsuario, id: string, d: AjusteMasivoValidado, ip: string): AsyncResult<PreciosGuardados, DomainError> {
    const p = await this.planMasivo(id, d);
    if (!p.ok) return p;
    if (p.value.cambios.length === 0) return err(domainError('VALIDACION', 'El ajuste no cambia ningún precio'));
    const actualizados = await this.repo.guardarPrecios(
      id,
      p.value.cambios.map(({ productoUnidadId, precio }) => ({ productoUnidadId, precio })),
      ORIGEN_MASIVO[d.modo],
      s.usuarioId,
    );
    await this.auditar(s, ip, 'AJUSTE_MASIVO_PRECIOS', id, null, { lista: p.value.lista.codigo, ...d, actualizados, bajoMargen: p.value.bajoMargen });
    return ok({ actualizados });
  }

  async historial(id: string, productoUnidadId: string): AsyncResult<HistorialPrecio, DomainError> {
    if (!(await this.repo.lista(id))) return err(NO_EXISTE);
    return ok(await this.repo.historial(id, productoUnidadId));
  }

  async escalas(id: string): AsyncResult<EscalasDescuento, DomainError> {
    if (!(await this.repo.lista(id))) return err(NO_EXISTE);
    const [escalas, arbol] = await Promise.all([this.repo.escalas(id), this.repo.categoriasArbol()]);
    const rutas = rutasCategorias(arbol);
    return ok(
      escalas.map((e) => ({
        id: e.id,
        alcance: e.producto ? 'PRODUCTO' : e.categoria ? 'CATEGORIA' : 'LISTA',
        producto: e.producto,
        categoria: e.categoria ? { id: e.categoria.id, ruta: rutas.get(e.categoria.id)?.ruta ?? e.categoria.nombre } : null,
        cantidadMinimaBase: dec(e.cantidadMinimaBase).toString(),
        descuentoPct: dec(e.descuentoPct).toFixed(2),
      })),
    );
  }

  async crearEscala(s: SesionUsuario, id: string, d: NuevaEscalaValidada, ip: string): AsyncResult<{ id: string }, DomainError> {
    const l = await this.repo.lista(id);
    if (!l) return err(NO_EXISTE);
    const escala = { ...d, productoId: d.alcance === 'PRODUCTO' ? d.productoId : null, categoriaId: d.alcance === 'CATEGORIA' ? d.categoriaId : null };
    if (escala.productoId && !(await this.repo.existeProductoActivo(escala.productoId))) {
      return err(domainError('VALIDACION', 'El producto no existe o está inactivo', { campo: 'productoId' }));
    }
    if (escala.categoriaId && !(await this.repo.existeCategoriaActiva(escala.categoriaId))) {
      return err(domainError('VALIDACION', 'La categoría no existe o está inactiva', { campo: 'categoriaId' }));
    }
    const r = await this.repo.crearEscala(id, escala);
    if (r.ok) await this.auditar(s, ip, 'CREAR_ESCALA_DESCUENTO', id, null, { lista: l.codigo, ...escala });
    return r;
  }

  async eliminarEscala(s: SesionUsuario, id: string, escalaId: string, ip: string): AsyncResult<void, DomainError> {
    const l = await this.repo.lista(id);
    if (!l) return err(NO_EXISTE);
    if (!(await this.repo.eliminarEscala(id, escalaId))) return err(domainError('NO_ENCONTRADO', 'El descuento no existe'));
    await this.auditar(s, ip, 'ELIMINAR_ESCALA_DESCUENTO', id, { escalaId }, null);
    return ok(undefined);
  }

  private auditar(s: SesionUsuario, ip: string, accion: string, id: string | null, anterior: Record<string, unknown> | null, nuevo: Record<string, unknown> | null) {
    return this.auditoria.registrar({
      modulo: 'VENTAS',
      accion,
      entidad: 'lista_precio',
      entidadId: id,
      documento: null,
      usuarioId: s.usuarioId,
      terminalId: s.terminal?.id ?? null,
      ip,
      valorAnterior: anterior,
      valorNuevo: nuevo,
    });
  }
}