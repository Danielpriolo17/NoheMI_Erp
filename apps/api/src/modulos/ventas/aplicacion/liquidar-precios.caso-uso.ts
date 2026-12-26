import { Inject, Injectable } from '@nestjs/common';
import type { LineaLiquidada, Liquidacion, SolicitudLiquidacionValidada } from '@nohemi/contracts';
import { type AsyncResult, type DomainError, cantidad, dec, domainError, err, ok } from '@nohemi/domain-core';
import { descuentoLibre, descuentoPorVolumen, liquidar } from '../dominio/precios';
import { PRECIOS, type PreciosRepositorio } from './puertos';

/**
 * RF-12 · Precios liquidados dinámicamente: lista del cliente (o la predeterminada como
 * respaldo), descuento por volumen, descuento manual y piso de margen mínimo. Es la misma
 * liquidación que usarán cotizaciones, preventa y POS.
 */
@Injectable()
export class LiquidarPrecios {
  constructor(@Inject(PRECIOS) private readonly repo: PreciosRepositorio) {}

  async ejecutar(d: SolicitudLiquidacionValidada): AsyncResult<Liquidacion, DomainError> {
    const predeterminada = await this.repo.predeterminada();
    if (!predeterminada) return err(domainError('VALIDACION', 'No hay lista de precios predeterminada'));
    // Al identificar al cliente se aplica su lista, salvo que se pida otra explícitamente
    const cliente = d.clienteId ? await this.repo.listaDeCliente(d.clienteId) : null;
    if (d.clienteId && !cliente) return err(domainError('NO_ENCONTRADO', 'El cliente no existe'));
    if (cliente && !cliente.activo) return err(domainError('VALIDACION', 'El cliente está inactivo', { campo: 'clienteId' }));
    const listaId = d.listaPrecioId ?? cliente?.listaPrecioId ?? null;
    const lista = listaId ? await this.repo.lista(listaId) : predeterminada;
    if (!lista?.activa) return err(domainError('VALIDACION', 'La lista de precios no existe o está inactiva', { campo: 'listaPrecioId' }));

    const [datos, escalas, libre] = await Promise.all([
      this.repo.datosLiquidacion(lista.id, predeterminada.id, d.lineas.map((l) => l.productoUnidadId)),
      this.repo.escalas(lista.id),
      this.repo.descuentoLibre().then(descuentoLibre),
    ]);

    const lineas: LineaLiquidada[] = [];
    for (const l of d.lineas) {
      const x = datos.get(l.productoUnidadId);
      if (!x?.presentacion.vendible) return err(domainError('VALIDACION', 'Una de las presentaciones no está habilitada para la venta'));
      const p = x.presentacion;
      const precioLista = x.precioLista ?? x.precioReferencia;
      const cantidadBase = cantidad(dec(l.cantidad).times(dec(p.factor))).toString();
      const r = liquidar({
        sku: p.sku,
        precioLista,
        factor: p.factor,
        cantidad: l.cantidad,
        ivaPct: p.ivaPct,
        cpp: p.cpp,
        margenMinimoPct: p.margenMinimoPct,
        descuentoVolumenPct: descuentoPorVolumen(escalas, p.productoId, x.categorias, cantidadBase),
        descuentoManualPct: l.descuentoManualPct,
        descuentoLibrePct: libre,
      });
      const comun = {
        productoUnidadId: p.productoUnidadId,
        productoId: p.productoId,
        sku: p.sku,
        nombre: p.nombre,
        unidad: p.unidad,
        factor: p.factor,
        cantidad: l.cantidad,
        cantidadBase,
        listaAplicada: x.precioLista !== null ? { id: lista.id, nombre: lista.nombre } : x.precioReferencia !== null ? { id: predeterminada.id, nombre: predeterminada.nombre } : null,
        ivaPct: dec(p.ivaPct).toFixed(2),
      };
      if (r.ok) {
        lineas.push({ ...comun, ...r.value, error: null });
      } else {
        const maximo = r.error.detalle?.descuentoMaximoPct;
        lineas.push({
          ...comun,
          precioLista,
          descuentoVolumenPct: '0.00',
          descuentoManualPct: dec(l.descuentoManualPct).toFixed(2),
          precioUnitario: '0',
          precioUnitarioConIva: '0.00',
          subtotal: '0.00',
          iva: '0.00',
          total: '0.00',
          estadoMargen: 'OK',
          descuentoMaximoPct: typeof maximo === 'string' ? maximo : null,
          requiereAutorizacion: false,
          error: { codigo: r.error.codigo === 'SIN_PRECIO' ? 'SIN_PRECIO' : 'MARGEN_MINIMO', mensaje: r.error.mensaje },
          precioMinimo: null,
        });
      }
    }
    const suma = (k: 'subtotal' | 'iva' | 'total') => lineas.reduce((t, l) => t.plus(dec(l[k])), dec(0)).toFixed(2);
    return ok({
      lista: { id: lista.id, codigo: lista.codigo, nombre: lista.nombre },
      cliente: cliente && d.clienteId ? { id: d.clienteId, razonSocial: cliente.razonSocial } : null,
      descuentoLibrePct: libre,
      lineas,
      subtotal: suma('subtotal'),
      iva: suma('iva'),
      total: suma('total'),
      bloqueada: lineas.some((l) => l.error !== null),
      requiereAutorizacion: lineas.some((l) => l.requiereAutorizacion),
    });
  }
}