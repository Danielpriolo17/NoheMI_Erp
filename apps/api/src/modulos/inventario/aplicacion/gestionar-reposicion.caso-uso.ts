import { Inject, Injectable } from '@nestjs/common';
import {
  NOMBRES_NIVEL_STOCK, type ParametrosStockProducto, type ResultadoSugerencias, type ResumenAlertasStock, type SugerenciaCompra,
} from '@nohemi/contracts';
import { type AsyncResult, type DomainError, dec, dinero, domainError, err, ok } from '@nohemi/domain-core';
import { AUDITORIA, type RegistroAuditoria } from '../../auditoria/auditoria.puerto';
import type { SesionUsuario } from '../../identidad/dominio/sesion';
import { PRIORIDAD_NIVEL, clasificarStock, consumoDiario, puntoReorden, sugerirCompra } from '../dominio/reposicion';
import { CONSULTAS_INVENTARIO, type ConsultasInventario, type FilaReposicion, type ParametrosStockValidados, REPOSICION, type ReposicionRepositorio } from './puertos';

/** Ventana para el consumo diario (≈ un trimestre). */
export const DIAS_HISTORIA = 90;
const MAX_ALERTAS_CAMPANA = 8;

const operaSucursal = (s: SesionUsuario, sucursalId: string) => s.sucursales.length === 0 || s.sucursales.includes(sucursalId);
const numeroCsv = (v: string | null | undefined) => (v ?? '').replace('.', ',');
const celda = (v: string) => (/[;"\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** RF-08 / RF-09 · Stock mínimo y máximo por bodega, alertas automáticas y sugerencias de compra. */
@Injectable()
export class GestionarReposicion {
  constructor(
    @Inject(REPOSICION) private readonly repo: ReposicionRepositorio,
    @Inject(CONSULTAS_INVENTARIO) private readonly consultas: ConsultasInventario,
    @Inject(AUDITORIA) private readonly auditoria: RegistroAuditoria,
  ) {}

  async parametros(productoId: string): AsyncResult<ParametrosStockProducto, DomainError> {
    const p = await this.repo.producto(productoId);
    if (!p) return err(domainError('NO_ENCONTRADO', 'El producto no existe'));
    const filas = await this.repo.parametrosProducto(productoId);
    return ok({ unidadBase: p.unidadBase, bodegas: filas.map(({ bodega: { sucursalId: _s, ...bodega }, ...f }) => ({ ...f, bodega })) });
  }

  async guardar(s: SesionUsuario, productoId: string, bodegaId: string, d: ParametrosStockValidados, ip: string): AsyncResult<void, DomainError> {
    const [p, bodega] = await Promise.all([this.repo.producto(productoId), this.consultas.bodega(bodegaId)]);
    if (!p) return err(domainError('NO_ENCONTRADO', 'El producto no existe'));
    if (!bodega) return err(domainError('NO_ENCONTRADO', 'La bodega no existe o está inactiva'));
    if (bodega.esVirtual) return err(domainError('VALIDACION', 'Las bodegas virtuales no llevan stock mínimo ni máximo'));
    if (!operaSucursal(s, bodega.sucursalId)) return err(domainError('PROHIBIDO', 'No opera la sucursal de esa bodega'));
    for (const [campo, valor] of [['mínimo', d.stockMinimo], ['máximo', d.stockMaximo]] as const) {
      if (dec(valor).decimalPlaces() > p.unidadBase.decimales) {
        return err(domainError('DECIMALES_NO_PERMITIDOS', `El ${campo} admite ${p.unidadBase.decimales === 0 ? 'solo enteros' : `hasta ${p.unidadBase.decimales} decimales`} (${p.unidadBase.codigo})`));
      }
    }
    const anterior = await this.repo.guardarParametros(productoId, bodegaId, d);
    await this.auditoria.registrar({
      modulo: 'INVENTARIO',
      accion: 'PARAMETROS_STOCK',
      entidad: 'inventario_saldo',
      entidadId: productoId,
      documento: bodega.codigo,
      usuarioId: s.usuarioId,
      terminalId: s.terminal?.id ?? null,
      ip,
      valorAnterior: anterior ? { ...anterior } : null,
      valorNuevo: { ...d },
    });
    return ok(undefined);
  }

  private evaluar(f: FilaReposicion) {
    const parametros = { stockMinimo: f.stockMinimo, stockMaximo: f.stockMaximo, diasReposicion: f.diasReposicion };
    const situacion = { fisico: f.fisico, disponible: f.disponible, porRecibir: f.porRecibir, consumoDiario: consumoDiario(f.salidasPeriodo, DIAS_HISTORIA) };
    return { parametros, situacion, nivel: clasificarStock(parametros, situacion) };
  }

  /** Conteos y lo más urgente para la campana del header. */
  async alertas(): Promise<ResumenAlertasStock> {
    const evaluadas = (await this.repo.parametrizadas({}, DIAS_HISTORIA))
      .map((f) => ({ f, nivel: this.evaluar(f).nivel }))
      .filter((x) => x.nivel !== 'NORMAL' && x.nivel !== 'SIN_PARAMETROS')
      .sort((a, b) => PRIORIDAD_NIVEL[a.nivel] - PRIORIDAD_NIVEL[b.nivel] || a.f.producto.nombre.localeCompare(b.f.producto.nombre, 'es'));
    const contar = (n: string) => evaluadas.filter((x) => x.nivel === n).length;
    return {
      agotados: contar('AGOTADO'),
      bajoMinimo: contar('BAJO_MINIMO'),
      reorden: contar('REORDEN'),
      sobreMaximo: contar('SOBRE_MAXIMO'),
      elementos: evaluadas.slice(0, MAX_ALERTAS_CAMPANA).map(({ f, nivel }) => ({
        producto: { id: f.producto.id, sku: f.producto.sku, nombre: f.producto.nombre, unidadBase: f.producto.unidadBase },
        bodega: f.bodega,
        nivel,
        disponible: f.disponible,
        fisico: f.fisico,
        stockMinimo: f.stockMinimo,
        stockMaximo: f.stockMaximo,
      })),
    };
  }

  /** Tablero de sugerencias de compra por quiebre de stock (y, si se pide, excesos). Costos: el controlador los oculta. */
  async sugerencias(f: { bodegaId?: string | undefined; categoriaId?: string | undefined; q?: string | undefined; conExceso: boolean }): Promise<ResultadoSugerencias> {
    const elementos: SugerenciaCompra[] = [];
    let total = dec(0);
    for (const fila of await this.repo.parametrizadas(f, DIAS_HISTORIA)) {
      const { parametros, situacion, nivel } = this.evaluar(fila);
      const exceso = nivel === 'SOBRE_MAXIMO';
      if (exceso ? !f.conExceso : nivel === 'NORMAL' || nivel === 'SIN_PARAMETROS') continue;
      const s = exceso ? null : sugerirCompra(parametros, situacion, fila.empaqueCompra?.factor ?? null, fila.producto.decimales);
      if (!exceso && !s) continue;
      const costoUnitario = dec(fila.producto.costoUltimo).gt(0) ? fila.producto.costoUltimo : fila.producto.cpp;
      const costoEstimado = s ? dinero(dec(s.base).times(dec(costoUnitario))) : null;
      if (costoEstimado) total = total.plus(costoEstimado);
      elementos.push({
        producto: {
          id: fila.producto.id,
          sku: fila.producto.sku,
          nombre: fila.producto.nombre,
          unidadBase: fila.producto.unidadBase,
          marca: fila.producto.marca,
          categoria: fila.producto.categoria,
        },
        bodega: fila.bodega,
        nivel,
        disponible: fila.disponible,
        fisico: fila.fisico,
        porRecibir: fila.porRecibir,
        stockMinimo: fila.stockMinimo,
        stockMaximo: fila.stockMaximo,
        diasReposicion: fila.diasReposicion,
        consumoDiario: situacion.consumoDiario,
        coberturaDias: s?.coberturaDias ?? null,
        puntoReorden: s?.puntoReorden ?? puntoReorden(parametros, situacion.consumoDiario).toString(),
        sugeridoBase: s?.base ?? null,
        sugeridoEmpaques: s?.empaques && fila.empaqueCompra ? { cantidad: s.empaques, codigo: fila.empaqueCompra.codigo, factor: fila.empaqueCompra.factor } : null,
        costoEstimado: costoEstimado?.toString() ?? null,
      });
    }
    elementos.sort((a, b) => PRIORIDAD_NIVEL[a.nivel] - PRIORIDAD_NIVEL[b.nivel] || a.producto.nombre.localeCompare(b.producto.nombre, 'es'));
    return { elementos, diasHistoria: DIAS_HISTORIA, totalEstimado: total.toString() };
  }

  /** Para enviar a compras o al proveedor desde Excel. */
  async sugerenciasCsv(f: Parameters<GestionarReposicion['sugerencias']>[0], conCostos: boolean): Promise<{ nombre: string; contenido: string }> {
    const r = await this.sugerencias(f);
    const encabezado = [
      'Estado', 'SKU', 'Producto', 'Marca', 'Categoría', 'Bodega', 'Unidad', 'Disponible', 'Mínimo', 'Máximo', 'Días reposición', 'Consumo diario', 'Punto de reorden',
      'Sugerido (unidad base)', 'Sugerido (empaques)', ...(conCostos ? ['Costo estimado'] : []),
    ];
    const filas = r.elementos.map((e) =>
      [
        NOMBRES_NIVEL_STOCK[e.nivel],
        e.producto.sku,
        e.producto.nombre,
        e.producto.marca ?? '',
        e.producto.categoria,
        `${e.bodega.codigo} ${e.bodega.nombre}`,
        e.producto.unidadBase,
        numeroCsv(e.disponible),
        numeroCsv(e.stockMinimo),
        numeroCsv(e.stockMaximo),
        String(e.diasReposicion),
        numeroCsv(e.consumoDiario),
        numeroCsv(e.puntoReorden),
        numeroCsv(e.sugeridoBase),
        e.sugeridoEmpaques ? `${numeroCsv(e.sugeridoEmpaques.cantidad)} ${e.sugeridoEmpaques.codigo}` : '',
        ...(conCostos ? [numeroCsv(e.costoEstimado)] : []),
      ]
        .map(celda)
        .join(';'),
    );
    return {
      nombre: `sugerencias-compra-${new Date().toISOString().slice(0, 10)}.csv`,
      contenido: `﻿${[encabezado.join(';'), ...filas].join('\r\n')}\r\n`,
    };
  }
}