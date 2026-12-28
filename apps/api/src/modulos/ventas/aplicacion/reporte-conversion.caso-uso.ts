import { Inject, Injectable } from '@nestjs/common';
import type { FiltroReporteConversionValidado, ReporteConversion } from '@nohemi/contracts';
import { dec } from '@nohemi/domain-core';
import { RELOJ, type Reloj } from '../../../comun/tiempo/reloj';
import { ENTORNO, type Entorno } from '../../../config/entorno';
import { fechaLocal } from '../../fiscal/dominio/numeracion';
import type { SesionUsuario } from '../../identidad/dominio/sesion';
import { porcentaje, veTodas } from '../dominio/cotizaciones';
import { COTIZACIONES, type CotizacionesRepositorio, type FilaReporteBruta } from './puertos-cotizaciones';

const tasas = (f: Omit<FilaReporteBruta, 'vendedorId' | 'vendedor'>) => ({
  emitidas: f.emitidas,
  convertidas: f.convertidas,
  parciales: f.parciales,
  vencidas: f.vencidas,
  anuladas: f.anuladas,
  valorCotizado: dec(f.valorCotizado).toFixed(2),
  valorConvertido: dec(f.valorConvertido).toFixed(2),
  tasaPct: porcentaje(f.convertidas + f.parciales, f.emitidas - f.anuladas),
  tasaValorPct: porcentaje(f.valorConvertido, f.valorCotizado),
});

/**
 * RF-13 · Tasa de conversión por vendedor: de las cotizaciones emitidas en el periodo (sin las
 * anuladas), cuántas llegaron a preventa y qué parte del valor cotizado se convirtió. Con alcance
 * PROPIO el vendedor ve solo su fila.
 */
@Injectable()
export class ReporteConversionCotizaciones {
  constructor(
    @Inject(COTIZACIONES) private readonly repo: CotizacionesRepositorio,
    @Inject(RELOJ) private readonly reloj: Reloj,
    @Inject(ENTORNO) private readonly entorno: Entorno,
  ) {}

  async ejecutar(s: SesionUsuario, f: FiltroReporteConversionValidado): Promise<ReporteConversion> {
    const hoy = fechaLocal(this.reloj.ahora(), this.entorno.ZONA_HORARIA);
    const filas = await this.repo.reporteConversion(f.desde, f.hasta, veTodas(s) ? null : s.usuarioId, hoy, this.entorno.ZONA_HORARIA, f.inactivos);
    const suma = (k: 'emitidas' | 'convertidas' | 'parciales' | 'vencidas' | 'anuladas') => filas.reduce((t, x) => t + x[k], 0);
    const sumaValor = (k: 'valorCotizado' | 'valorConvertido') => filas.reduce((t, x) => t.plus(dec(x[k])), dec(0)).toString();
    return {
      desde: f.desde,
      hasta: f.hasta,
      filas: filas.map((x) => ({ vendedor: { id: x.vendedorId, nombre: x.vendedor }, ...tasas(x) })),
      totales: tasas({
        emitidas: suma('emitidas'),
        convertidas: suma('convertidas'),
        parciales: suma('parciales'),
        vencidas: suma('vencidas'),
        anuladas: suma('anuladas'),
        valorCotizado: sumaValor('valorCotizado'),
        valorConvertido: sumaValor('valorConvertido'),
      }),
    };
  }
}