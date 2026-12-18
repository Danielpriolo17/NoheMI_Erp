import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Req } from '@nestjs/common';
import {
  AlcanceConteo, type AlcanceConteoValidado, AnulacionConteo, AprobacionConteo, type AprobacionConteoValidada, type ConteoCreado, type ConteoDetalle, FiltroConteos,
  FiltroInformeIra, type InformeIra, LineaAgregada, type LineaConteoCreada, type ListaConteos, RegistroConteo, type RegistroConteoValidado, type ResultadoAbc,
  type ResumenConteos, type RondaTerminada, type VistaPreviaConteo,
} from '@nohemi/contracts';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { desenvolver } from '../../../comun/errores/excepcion-dominio';
import { ValidacionZod } from '../../../comun/http/validacion-zod.pipe';
import type { SesionUsuario } from '../../identidad/dominio/sesion';
import { Enmascarar, RequierePermiso, SesionActual } from '../../identidad/interfaz/decoradores';
import { AdministrarConteos } from '../aplicacion/administrar-conteos.caso-uso';

/** RBAC por campo: valorización de diferencias y costos del ajuste. */
const COSTOS = { 'campo:ver_costos': ['valorNeto', 'valorSobrantes', 'valorFaltantes', 'valorDiferencia', 'costoUnitario'] } as const;

/**
 * RF-11 · Toma física por conteos cíclicos ABC. La matriz RBAC agrupa «Traslados y toma física»:
 * contar es `traslados:crear`; aprobar las diferencias exige además `ajustes:aprobar`.
 */
@Controller('inventario/conteos')
export class ConteosController {
  constructor(private readonly conteos: AdministrarConteos) {}

  @Get()
  @RequierePermiso('traslados:leer')
  @Enmascarar(COSTOS)
  listar(@Query(new ValidacionZod(FiltroConteos)) f: z.output<typeof FiltroConteos>, @SesionActual() s: SesionUsuario): Promise<ListaConteos> {
    return this.conteos.listar(s, f);
  }

  @Get('resumen')
  @RequierePermiso('traslados:leer')
  resumen(@SesionActual() s: SesionUsuario): Promise<ResumenConteos> {
    return this.conteos.resumen(s);
  }

  @Get('informe')
  @RequierePermiso('traslados:leer')
  @Enmascarar(COSTOS)
  async informe(@Query(new ValidacionZod(FiltroInformeIra)) f: z.output<typeof FiltroInformeIra>, @SesionActual() s: SesionUsuario): Promise<InformeIra> {
    return desenvolver(await this.conteos.informe(s, f));
  }

  @Post('abc/recalcular')
  @RequierePermiso('traslados:aprobar')
  recalcularAbc(@SesionActual() s: SesionUsuario, @Req() req: FastifyRequest): Promise<ResultadoAbc> {
    return this.conteos.recalcularAbc(s, req.ip);
  }

  @Post('vista-previa')
  @RequierePermiso('traslados:crear')
  @HttpCode(200)
  async vistaPrevia(@Body(new ValidacionZod(AlcanceConteo)) a: AlcanceConteoValidado, @SesionActual() s: SesionUsuario): Promise<VistaPreviaConteo> {
    return desenvolver(await this.conteos.vistaPrevia(s, a));
  }

  @Post()
  @RequierePermiso('traslados:crear')
  async crear(@Body(new ValidacionZod(AlcanceConteo)) a: AlcanceConteoValidado, @SesionActual() s: SesionUsuario, @Req() req: FastifyRequest): Promise<ConteoCreado> {
    return desenvolver(await this.conteos.crear(s, a, req.ip));
  }

  @Get(':id')
  @RequierePermiso('traslados:leer')
  @Enmascarar(COSTOS)
  async detalle(@Param('id', new ParseUUIDPipe()) id: string, @SesionActual() s: SesionUsuario): Promise<ConteoDetalle> {
    return desenvolver(await this.conteos.detalle(s, id));
  }

  @Post(':id/lineas')
  @RequierePermiso('traslados:crear')
  async agregar(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(LineaAgregada)) d: z.output<typeof LineaAgregada>,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<LineaConteoCreada> {
    return desenvolver(await this.conteos.agregar(s, id, d.productoId, req.ip));
  }

  @Put(':id/lineas/:lineaId')
  @RequierePermiso('traslados:crear')
  @HttpCode(204)
  async registrar(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('lineaId', new ParseUUIDPipe()) lineaId: string,
    @Body(new ValidacionZod(RegistroConteo)) d: RegistroConteoValidado,
    @SesionActual() s: SesionUsuario,
  ): Promise<void> {
    desenvolver(await this.conteos.registrar(s, id, lineaId, d));
  }

  @Post(':id/terminar')
  @RequierePermiso('traslados:crear')
  @HttpCode(200)
  async terminar(@Param('id', new ParseUUIDPipe()) id: string, @SesionActual() s: SesionUsuario, @Req() req: FastifyRequest): Promise<RondaTerminada> {
    return desenvolver(await this.conteos.terminar(s, id, req.ip));
  }

  @Post(':id/aprobar')
  @RequierePermiso('traslados:aprobar', 'ajustes:aprobar')
  @HttpCode(204)
  async aprobar(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(AprobacionConteo)) d: AprobacionConteoValidada,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    desenvolver(await this.conteos.aprobar(s, id, d, req.ip));
  }

  @Post(':id/anular')
  @RequierePermiso('traslados:aprobar')
  @HttpCode(204)
  async anular(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(AnulacionConteo)) d: z.output<typeof AnulacionConteo>,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    desenvolver(await this.conteos.anular(s, id, d.motivo, req.ip));
  }
}