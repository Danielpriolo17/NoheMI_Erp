import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import {
  AnulacionPreventa, CodigoTicket, DatosPreventa, type DatosPreventaValidados, FiltroPreventas, type FiltroPreventasValidado, type ListaPreventas,
  type OpcionesPreventa, type PreventaCreada, type PreventaDetalle,
} from '@nohemi/contracts';
import type { FastifyRequest } from 'fastify';
import { desenvolver } from '../../../comun/errores/excepcion-dominio';
import { ValidacionZod } from '../../../comun/http/validacion-zod.pipe';
import type { SesionUsuario } from '../../identidad/dominio/sesion';
import { RequiereAlgunPermiso, RequierePermiso, SesionActual } from '../../identidad/interfaz/decoradores';
import { AdministrarPreventas } from '../aplicacion/administrar-preventas.caso-uso';

/**
 * RF-14a · Preventa de mostrador: la arma el vendedor («3. Cotizaciones y preventa») y la consulta
 * o anula la caja que la cobra («Facturación POS»). El caso de uso aplica alcance y estado.
 */
@Controller('ventas/preventas')
export class PreventasController {
  constructor(private readonly preventas: AdministrarPreventas) {}

  @Get('opciones')
  @RequierePermiso('cotizaciones:crear')
  opciones(@SesionActual() s: SesionUsuario): Promise<OpcionesPreventa> {
    return this.preventas.opciones(s);
  }

  @Get()
  @RequiereAlgunPermiso('cotizaciones:leer', 'facturacion:leer')
  listar(@Query(new ValidacionZod(FiltroPreventas)) f: FiltroPreventasValidado, @SesionActual() s: SesionUsuario): Promise<ListaPreventas> {
    return this.preventas.listar(s, f);
  }

  @Post()
  @RequierePermiso('cotizaciones:crear')
  async crear(@Body(new ValidacionZod(DatosPreventa)) d: DatosPreventaValidados, @SesionActual() s: SesionUsuario, @Req() req: FastifyRequest): Promise<PreventaCreada> {
    return desenvolver(await this.preventas.crear(s, d, req.ip));
  }

  /** Lo que lee el escáner de la caja: PV00000123. */
  @Get('ticket/:codigo')
  @RequiereAlgunPermiso('cotizaciones:leer', 'facturacion:leer')
  async porTicket(@Param('codigo', new ValidacionZod(CodigoTicket)) codigo: string, @SesionActual() s: SesionUsuario): Promise<PreventaDetalle> {
    return desenvolver(await this.preventas.porTicket(s, codigo));
  }

  @Get(':id')
  @RequiereAlgunPermiso('cotizaciones:leer', 'facturacion:leer')
  async detalle(@Param('id', new ParseUUIDPipe()) id: string, @SesionActual() s: SesionUsuario): Promise<PreventaDetalle> {
    return desenvolver(await this.preventas.detalle(s, id));
  }

  @Post(':id/anulacion')
  @RequiereAlgunPermiso('cotizaciones:crear', 'facturacion:crear', 'cotizaciones:anular')
  @HttpCode(204)
  async anular(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(AnulacionPreventa)) d: AnulacionPreventa,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    desenvolver(await this.preventas.anular(s, id, d.motivo, req.ip));
  }
}