import { Inject, Injectable } from '@nestjs/common';
import { type ExistenciasProducto, type ListaBodegas, NOMBRES_MOVIMIENTO_KARDEX, type ResultadoExistencias, type ResultadoKardex } from '@nohemi/contracts';
import { type AsyncResult, type DomainError, dec, domainError, err, ok } from '@nohemi/domain-core';
import { equivalencias, valorizar } from '../dominio/kardex';
import { CONSULTAS_INVENTARIO, type ConsultasInventario, type FilaExistencia, type FiltroExistenciasValidado, type FiltroKardexValidado } from './puertos';

/** Filas exportables por archivo (≈ 2 años de movimientos de un SKU de alta rotación). */
const MAX_EXPORTACION = 20_000;

const aExistencia = ({ presentaciones, ...f }: FilaExistencia) => ({
  ...f,
  equivalencia: equivalencias(f.fisico, f.producto.unidadBase.codigo, presentaciones),
  valor: valorizar(f.fisico, f.cpp),
});

/** Números para CSV en Excel con configuración regional es-CO: coma decimal, sin miles. */
const numeroCsv = (v: string) => v.replace('.', ',');
const celda = (v: string) => (/[;"\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** RF-06 / RF-09 · Existencias en unidad base y empaques, y Kardex valorizado. */
@Injectable()
export class ConsultarInventario {
  constructor(@Inject(CONSULTAS_INVENTARIO) private readonly repo: ConsultasInventario) {}

  bodegas(): Promise<ListaBodegas> {
    return this.repo.bodegas();
  }

  /** Los costos y valores se retiran en el controlador según las capacidades de la sesión. */
  async existencias(f: FiltroExistenciasValidado): Promise<ResultadoExistencias> {
    const r = await this.repo.existencias(f);
    return { elementos: r.filas.map(aExistencia), hayMas: r.hayMas, valorTotal: r.valorTotal };
  }

  async existenciasProducto(productoId: string): AsyncResult<ExistenciasProducto, DomainError> {
    const r = await this.repo.existenciasProducto(productoId);
    if (!r) return err(domainError('NO_ENCONTRADO', 'El producto no existe'));
    const porBodega = r.filas.map(aExistencia);
    const fisico = porBodega.reduce((t, e) => t.plus(dec(e.fisico)), dec(0)).toString();
    const disponible = porBodega.reduce((t, e) => t.plus(dec(e.disponible)), dec(0)).toString();
    return ok({
      porBodega,
      total: { fisico, disponible, equivalencia: equivalencias(fisico, r.unidadBase, r.filas[0]?.presentaciones ?? []) },
      cpp: r.cpp,
      valor: valorizar(fisico, r.cpp),
    });
  }

  async kardex(f: FiltroKardexValidado): AsyncResult<ResultadoKardex, DomainError> {
    const producto = await this.repo.productoKardex(f.productoId);
    if (!producto) return err(domainError('NO_ENCONTRADO', 'El producto no existe'));
    const filas = await this.repo.kardex(f);
    const elementos = filas.slice(0, f.limite);
    return ok({ producto, elementos, siguiente: filas.length > f.limite ? (elementos.at(-1)?.id ?? null) : null });
  }

  /** Kardex completo en orden cronológico, listo para Excel. Sin costos si la sesión no los ve. */
  async kardexCsv(f: Omit<FiltroKardexValidado, 'limite' | 'antesDe'>, conCostos: boolean): AsyncResult<{ nombre: string; contenido: string }, DomainError> {
    const producto = await this.repo.productoKardex(f.productoId);
    if (!producto) return err(domainError('NO_ENCONTRADO', 'El producto no existe'));
    const filas = (await this.repo.kardex({ ...f, limite: MAX_EXPORTACION })).slice(0, MAX_EXPORTACION).reverse();
    const encabezado = [
      'Fecha', 'Fecha contable', 'Bodega', 'Movimiento', 'Documento', `Entrada (${producto.unidadBase})`, `Salida (${producto.unidadBase})`, 'Saldo',
      ...(conCostos ? ['Costo unitario', 'Costo total', 'CPP'] : []),
      'Usuario',
    ];
    const lineas = filas.map((k) =>
      [
        k.fecha.replace('T', ' ').slice(0, 19),
        k.fechaContable,
        `${k.bodega.codigo} ${k.bodega.nombre}`,
        NOMBRES_MOVIMIENTO_KARDEX[k.tipo],
        k.documento.numero,
        k.naturaleza === 'ENTRADA' ? numeroCsv(k.cantidad) : '',
        k.naturaleza === 'SALIDA' ? numeroCsv(k.cantidad) : '',
        numeroCsv(k.saldoNuevo),
        ...(conCostos ? [numeroCsv(k.costoUnitario), numeroCsv(k.costoTotal), numeroCsv(k.cppNuevo)] : []),
        k.usuario,
      ]
        .map(celda)
        .join(';'),
    );
    // BOM para que Excel reconozca UTF-8 (tildes y ñ)
    const contenido = `﻿${[`Kardex ${producto.sku} · ${producto.nombre}`, encabezado.join(';'), ...lineas].join('\r\n')}\r\n`;
    return ok({ nombre: `kardex-${producto.sku}-${new Date().toISOString().slice(0, 10)}.csv`, contenido });
  }
}