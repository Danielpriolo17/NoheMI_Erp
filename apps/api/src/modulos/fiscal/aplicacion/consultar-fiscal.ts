import { Inject, Injectable } from '@nestjs/common';
import type { AlertaFiscal, ListaAlertasFiscales, ListaConsecutivos, ListaResoluciones } from '@nohemi/contracts';
import { alertasDeConsecutivo, alertasDeResolucion, diasEntre, ordenarAlertas, usoDeRango } from '../dominio/numeracion';
import { CalendarioFiscal } from './calendario-fiscal';
import { FISCAL_LECTURA, type FilaConsecutivo, type FiscalLectura } from './puertos';

const alcanceTexto = (c: FilaConsecutivo): string =>
  c.terminal ? c.terminal.codigo : c.sucursal ? `Sucursal ${c.sucursal.nombre}` : 'Todas las sucursales';

/** Vistas de lectura de RF-03: resoluciones, consecutivos y alertas preventivas. */
@Injectable()
export class ConsultarFiscal {
  constructor(
    @Inject(FISCAL_LECTURA) private readonly lectura: FiscalLectura,
    private readonly calendario: CalendarioFiscal,
  ) {}

  async resoluciones(): Promise<ListaResoluciones> {
    const hoy = this.calendario.hoy();
    const filas = await this.lectura.listarResoluciones();
    return {
      elementos: filas.map((r) => ({
        id: r.id,
        tipoDocumento: r.tipoDocumento,
        numeroResolucion: r.numeroResolucion,
        prefijo: r.prefijo,
        numeroDesde: r.desde,
        numeroHasta: r.hasta,
        vigenteDesde: r.vigenteDesde,
        vigenteHasta: r.vigenteHasta,
        esContingencia: r.esContingencia,
        estado: r.estado,
        usados: r.usados,
        porcentajeUso: usoDeRango({ ...r, siguiente: r.desde + r.usados }).porcentaje,
        diasRestantes: diasEntre(hoy, r.vigenteHasta),
        consecutivos: r.consecutivos,
      })),
    };
  }

  async consecutivos(): Promise<ListaConsecutivos> {
    const filas = await this.lectura.listarConsecutivos();
    return {
      elementos: filas.map((c) => {
        const uso = usoDeRango(c);
        return {
          id: c.id,
          tipoDocumento: c.tipoDocumento,
          prefijo: c.prefijo,
          resolucion: c.resolucion ? { id: c.resolucion.id, numero: c.resolucion.numero, vigenteHasta: c.resolucion.vigenteHasta } : null,
          alcance: c.alcance,
          sucursal: c.sucursal,
          terminal: c.terminal,
          rangoDesde: c.desde,
          rangoHasta: c.hasta,
          siguiente: c.siguiente,
          usados: uso.usados,
          disponibles: uso.disponibles,
          porcentajeUso: uso.porcentaje,
          estado: c.estado,
        };
      }),
    };
  }

  /** RF-03 · Alertas preventivas: 85 % del rango o 15 días antes del vencimiento. */
  async alertas(): Promise<ListaAlertasFiscales> {
    const hoy = this.calendario.hoy();
    const [resoluciones, consecutivos] = await Promise.all([this.lectura.listarResoluciones(), this.lectura.listarConsecutivos()]);
    const alertas: AlertaFiscal[] = [
      ...resoluciones.flatMap((r) => alertasDeResolucion(r, hoy)),
      ...consecutivos.flatMap((c) =>
        alertasDeConsecutivo({
          ...c,
          alcanceTexto: alcanceTexto(c),
          cubreResolucionCompleta: c.resolucion !== null && c.desde === c.resolucion.desde && c.hasta === c.resolucion.hasta,
        }),
      ),
    ];
    return { elementos: ordenarAlertas(alertas) };
  }
}