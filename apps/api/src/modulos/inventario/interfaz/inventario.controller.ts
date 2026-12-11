import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Query, Req, Res } from '@nestjs/common';
import {
  type AjusteDetalle, AprobacionAjuste, type ExistenciasProducto, FiltroAjustes, FiltroExistencias, FiltroKardex, type IdAjusteCreado, type ListaAjustes,
  type ListaBodegas, NuevoAjuste, type NuevoAjusteValidado, RechazoAjuste, type ResultadoExistencias, type ResultadoKardex,
} from '@nohemi/contracts';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { desenvolver } from '../../../comun/errores/excepcion-dominio';
import { ValidacionZod } from '../../../comun/http/validacion-zod.pipe';
import { type SesionUsuario, tieneCapacidad } from '../../identidad/dominio/sesion';
import { Enmascarar, RequierePermiso, SesionActual } from '../../identidad/interfaz/decoradores';
import { AdministrarAjustes } from '../aplicacion/administrar-ajustes.caso-uso';
import { ConsultarInventario } from '../aplicacion/consultar-inventario';

/** RBAC por campo: costos (CPP, costo de cada movimiento) y existencias valorizadas. */
const EXISTENCIAS = { 'campo:ver_costos': ['cpp'], 'campo:ver_valorizado': ['valor', 'valorTotal'] } as const;
const KARDEX = { 'campo:ver_costos': ['costoUnitario', 'costoTotal', 'cppAnterior', 'cppNuevo'] } as const;
const AJUSTE = { 'campo:ver_costos': ['costoUnitario', 'costoTotal', 'cpp', 'valorTotal'] } as const;

/** RF-06 / RF-09 / RF-11 · Existencias, Kardex valorizado y ajustes de inventario. */
@Controller('inventario')
export class InventarioController {
  constructor(
    private readonly consultar: ConsultarInventario,
    private readonly ajustes: AdministrarAjustes,
  ) {}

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