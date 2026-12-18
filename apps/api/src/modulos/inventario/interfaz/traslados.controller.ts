import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import {
  ConteoTraslado, type ConteoTrasladoValidado, FiltroInvestigaciones, FiltroResponsables, FiltroTraslados, type ListaInvestigaciones, type ListaTraslados, MotivoTraslado,
  NuevoTraslado, type NuevoTrasladoValidado, ResolucionInvestigacion, type ResponsableTransporte, type ResumenTraslados, type TrasladoCreado,
  type TrasladoDetalle, type TrasladoRecibido,
} from '@nohemi/contracts';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { desenvolver } from '../../../comun/errores/excepcion-dominio';
import { ValidacionZod } from '../../../comun/http/validacion-zod.pipe';
import type { SesionUsuario } from '../../identidad/dominio/sesion';
import { Enmascarar, RequierePermiso, SesionActual } from '../../identidad/interfaz/decoradores';
import { AdministrarTraslados } from '../aplicacion/administrar-traslados.caso-uso';

/** RBAC por campo: el valor al costo de lo trasladado y de los faltantes. */
const COSTOS = { 'campo:ver_costos': ['valor', 'costoUnitario'] } as const;

/** RF-10 · Traslados entre bodegas y sucursales, y cuentas de investigación de faltantes. */
@Controller('inventario/traslados')
export class TrasladosController {
  constructor(private readonly traslados: AdministrarTraslados) {}

  @Get()
  @RequierePermiso('traslados:leer')
  @Enmascarar(COSTOS)
  listar(@Query(new ValidacionZod(FiltroTraslados)) f: z.output<typeof FiltroTraslados>, @SesionActual() s: SesionUsuario): Promise<ListaTraslados> {
    return this.traslados.listar(s, f);
  }

  @Get('resumen')
  @RequierePermiso('traslados:leer')
  resumen(@SesionActual() s: SesionUsuario): Promise<ResumenTraslados> {
    return this.traslados.resumen(s);
  }

  @Get('responsables')
  @RequierePermiso('traslados:crear')
  responsables(@Query(new ValidacionZod(FiltroResponsables)) f: z.output<typeof FiltroResponsables>): Promise<ResponsableTransporte[]> {
    return this.traslados.responsables(f.q);
  }

  @Get('investigaciones')
  @RequierePermiso('traslados:leer')
  @Enmascarar(COSTOS)
  investigaciones(@Query(new ValidacionZod(FiltroInvestigaciones)) f: z.output<typeof FiltroInvestigaciones>, @SesionActual() s: SesionUsuario): Promise<ListaInvestigaciones> {
    return this.traslados.investigaciones(s, f.estado);
  }

  @Post('investigaciones/:id/resolver')
  @RequierePermiso('traslados:aprobar')
  @HttpCode(204)
  async resolver(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(ResolucionInvestigacion)) d: z.output<typeof ResolucionInvestigacion>,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    desenvolver(await this.traslados.resolver(s, id, d.decision, d.resolucion, req.ip));
  }

  @Get(':id')
  @RequierePermiso('traslados:leer')
  @Enmascarar(COSTOS)
  async detalle(@Param('id', new ParseUUIDPipe()) id: string, @SesionActual() s: SesionUsuario): Promise<TrasladoDetalle> {
    return desenvolver(await this.traslados.detalle(s, id));
  }

  @Post()
  @RequierePermiso('traslados:crear')
  async despachar(@Body(new ValidacionZod(NuevoTraslado)) d: NuevoTrasladoValidado, @SesionActual() s: SesionUsuario, @Req() req: FastifyRequest): Promise<TrasladoCreado> {
    return desenvolver(await this.traslados.despachar(s, d, req.ip));
  }

  @Post(':id/recibir')
  @RequierePermiso('traslados:crear')
  async recibir(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(ConteoTraslado)) d: ConteoTrasladoValidado,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<TrasladoRecibido> {
    return desenvolver(await this.traslados.recibir(s, id, d, req.ip));
  }

  @Post(':id/anular')
  @RequierePermiso('traslados:aprobar')
  @HttpCode(204)
  async anular(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(MotivoTraslado)) d: z.output<typeof MotivoTraslado>,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    desenvolver(await this.traslados.anular(s, id, d.motivo, req.ip));
  }
}