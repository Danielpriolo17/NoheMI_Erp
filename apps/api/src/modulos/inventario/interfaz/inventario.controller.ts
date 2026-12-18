import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Req, Res } from '@nestjs/common';
import {
  type AjusteDetalle, AprobacionAjuste, type CertificadoSerie, type ControlMermas, type ExistenciasProducto, FiltroAjustes, FiltroControlMermas,
  FiltroExistencias, FiltroKardex, FiltroSeries, FiltroSugerencias, type IdAjusteCreado, type ListaAjustes, type ListaBodegas, type ListaSeries, NuevaMerma,
  type NuevaMermaValidada, NuevoAjuste, type NuevoAjusteValidado, ParametrosStockEntrada, type ParametrosStockProducto, RechazoAjuste,
  type ResultadoExistencias, type ResultadoKardex, type ResultadoMerma, type ResultadoSugerencias, type ResumenAlertasStock,
} from '@nohemi/contracts';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { desenvolver } from '../../../comun/errores/excepcion-dominio';
import { ValidacionZod } from '../../../comun/http/validacion-zod.pipe';
import { type SesionUsuario, tieneCapacidad } from '../../identidad/dominio/sesion';
import { Enmascarar, RequierePermiso, SesionActual } from '../../identidad/interfaz/decoradores';
import { AdministrarAjustes } from '../aplicacion/administrar-ajustes.caso-uso';
import { ConsultarInventario } from '../aplicacion/consultar-inventario';
import { ConsultarSeries } from '../aplicacion/consultar-series';
import { GestionarReposicion } from '../aplicacion/gestionar-reposicion.caso-uso';
import { RegistrarMerma } from '../aplicacion/registrar-merma.caso-uso';

/** RBAC por campo: costos (CPP, costo de cada movimiento) y existencias valorizadas. */
const EXISTENCIAS = { 'campo:ver_costos': ['cpp'], 'campo:ver_valorizado': ['valor', 'valorTotal'] } as const;
const KARDEX = { 'campo:ver_costos': ['costoUnitario', 'costoTotal', 'cppAnterior', 'cppNuevo'] } as const;
const AJUSTE = { 'campo:ver_costos': ['costoUnitario', 'costoTotal', 'cpp', 'valorTotal'] } as const;
const SUGERENCIAS = { 'campo:ver_costos': ['costoEstimado', 'totalEstimado'] } as const;

/** RF-06 / RF-09 / RF-11 · Existencias, Kardex valorizado y ajustes de inventario. */
@Controller('inventario')
export class InventarioController {
  constructor(
    private readonly consultar: ConsultarInventario,
    private readonly ajustes: AdministrarAjustes,
    private readonly reposicion: GestionarReposicion,
    private readonly mermas: RegistrarMerma,
    private readonly series: ConsultarSeries,
  ) {}

  // — Parámetros de stock, alertas y sugerencias de compra (RF-08 / RF-09) —

  @Get('parametros-stock/producto/:id')
  @RequierePermiso('catalogo:leer')
  async parametrosStock(@Param('id', new ParseUUIDPipe()) id: string): Promise<ParametrosStockProducto> {
    return desenvolver(await this.reposicion.parametros(id));
  }

  @Put('parametros-stock/:productoId/:bodegaId')
  @RequierePermiso('compras:editar')
  @HttpCode(204)
  async guardarParametrosStock(
    @Param('productoId', new ParseUUIDPipe()) productoId: string,
    @Param('bodegaId', new ParseUUIDPipe()) bodegaId: string,
    @Body(new ValidacionZod(ParametrosStockEntrada)) d: z.output<typeof ParametrosStockEntrada>,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    desenvolver(await this.reposicion.guardar(s, productoId, bodegaId, d, req.ip));
  }

  @Get('alertas-stock')
  @RequierePermiso('compras:leer')
  alertasStock(): Promise<ResumenAlertasStock> {
    return this.reposicion.alertas();
  }

  @Get('sugerencias-compra')
  @RequierePermiso('compras:leer')
  @Enmascarar(SUGERENCIAS)
  sugerenciasCompra(@Query(new ValidacionZod(FiltroSugerencias)) f: z.output<typeof FiltroSugerencias>): Promise<ResultadoSugerencias> {
    return this.reposicion.sugerencias(f);
  }

  @Get('sugerencias-compra/exportar')
  @RequierePermiso('compras:leer')
  @Header('Cache-Control', 'no-store')
  async exportarSugerencias(
    @Query(new ValidacionZod(FiltroSugerencias)) f: z.output<typeof FiltroSugerencias>,
    @SesionActual() s: SesionUsuario,
    @Res({ passthrough: true }) res: FastifyReply,
  ): Promise<string> {
    const archivo = await this.reposicion.sugerenciasCsv(f, tieneCapacidad(s, 'campo:ver_costos'));
    res.header('Content-Type', 'text/csv; charset=utf-8').header('Content-Disposition', `attachment; filename="${archivo.nombre}"`);
    return archivo.contenido;
  }

  // — Merma de corte y apertura de empaques (CB-05) —

  @Post('mermas')
  @RequierePermiso('ajustes:crear')
  async registrarMerma(
    @Body(new ValidacionZod(NuevaMerma)) d: NuevaMermaValidada,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<ResultadoMerma> {
    return desenvolver(await this.mermas.registrar(s, d, req.ip));
  }

  @Get('mermas')
  @RequierePermiso('ajustes:leer')
  controlMermas(@Query(new ValidacionZod(FiltroControlMermas)) f: z.output<typeof FiltroControlMermas>): Promise<ControlMermas> {
    return this.mermas.control(f.periodo, f.soloExcedidas);
  }

  // — Trazabilidad por número de serie (RF-09) —

  @Get('series')
  @RequierePermiso('catalogo:leer')
  listarSeries(@Query(new ValidacionZod(FiltroSeries)) f: z.output<typeof FiltroSeries>): Promise<ListaSeries> {
    return this.series.listar(f);
  }

  @Get('series/:id')
  @RequierePermiso('catalogo:leer')
  async certificadoSerie(@Param('id', new ParseUUIDPipe()) id: string): Promise<CertificadoSerie> {
    return desenvolver(await this.series.certificado(id));
  }

  @Get('bodegas')
  @RequierePermiso('catalogo:leer')
  bodegas(): Promise<ListaBodegas> {
    return this.consultar.bodegas();
  }

  @Get('existencias')
  @RequierePermiso('catalogo:leer')
  @Enmascarar(EXISTENCIAS)
  existencias(@Query(new ValidacionZod(FiltroExistencias)) f: z.output<typeof FiltroExistencias>): Promise<ResultadoExistencias> {
    return this.consultar.existencias(f);
  }

  @Get('existencias/producto/:id')
  @RequierePermiso('catalogo:leer')
  @Enmascarar(EXISTENCIAS)
  async existenciasProducto(@Param('id', new ParseUUIDPipe()) id: string): Promise<ExistenciasProducto> {
    return desenvolver(await this.consultar.existenciasProducto(id));
  }

  @Get('kardex')
  @RequierePermiso('catalogo:leer')
  @Enmascarar(KARDEX)
  async kardex(@Query(new ValidacionZod(FiltroKardex)) f: z.output<typeof FiltroKardex>): Promise<ResultadoKardex> {
    return desenvolver(await this.consultar.kardex(f));
  }

  /** Exportación para Excel (CSV con «;» y coma decimal). */
  @Get('kardex/exportar')
  @RequierePermiso('catalogo:leer')
  @Header('Cache-Control', 'no-store')
  async exportarKardex(
    @Query(new ValidacionZod(FiltroKardex)) f: z.output<typeof FiltroKardex>,
    @SesionActual() s: SesionUsuario,
    @Res({ passthrough: true }) res: FastifyReply,
  ): Promise<string> {
    const { limite: _limite, antesDe: _antesDe, ...filtro } = f;
    const archivo = desenvolver(await this.consultar.kardexCsv(filtro, tieneCapacidad(s, 'campo:ver_costos')));
    res.header('Content-Type', 'text/csv; charset=utf-8').header('Content-Disposition', `attachment; filename="${archivo.nombre}"`);
    return archivo.contenido;
  }

  /** Sin @RequierePermiso: con ajustes:leer se ven todos; con ajustes:crear, los propios. */
  @Get('ajustes')
  @Enmascarar(AJUSTE)
  async listarAjustes(@Query(new ValidacionZod(FiltroAjustes)) f: z.output<typeof FiltroAjustes>, @SesionActual() s: SesionUsuario): Promise<ListaAjustes> {
    return desenvolver(await this.ajustes.listar(s, f));
  }

  @Get('ajustes/:id')
  @Enmascarar(AJUSTE)
  async detalleAjuste(@Param('id', new ParseUUIDPipe()) id: string, @SesionActual() s: SesionUsuario): Promise<AjusteDetalle> {
    return desenvolver(await this.ajustes.detalle(s, id));
  }

  @Post('ajustes')
  @RequierePermiso('ajustes:crear')
  async proponerAjuste(
    @Body(new ValidacionZod(NuevoAjuste)) d: NuevoAjusteValidado,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<IdAjusteCreado> {
    return desenvolver(await this.ajustes.proponer(s, d, req.ip));
  }

  @Post('ajustes/:id/aprobar')
  @RequierePermiso('ajustes:aprobar')
  @HttpCode(204)
  async aprobarAjuste(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(AprobacionAjuste)) d: z.output<typeof AprobacionAjuste>,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    desenvolver(await this.ajustes.aprobar(s, id, d, req.ip));
  }

  @Post('ajustes/:id/rechazar')
  @RequierePermiso('ajustes:aprobar')
  @HttpCode(204)
  async rechazarAjuste(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(RechazoAjuste)) d: RechazoAjuste,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    desenvolver(await this.ajustes.rechazar(s, id, d.motivo, req.ip));
  }

  @Post('ajustes/:id/anular')
  @RequierePermiso('ajustes:crear')
  @HttpCode(204)
  async anularAjuste(@Param('id', new ParseUUIDPipe()) id: string, @SesionActual() s: SesionUsuario, @Req() req: FastifyRequest): Promise<void> {
    desenvolver(await this.ajustes.anular(s, id, req.ip));
  }
}