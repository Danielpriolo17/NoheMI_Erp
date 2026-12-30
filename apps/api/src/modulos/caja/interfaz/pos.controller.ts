import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import {
  DatosCobro, type DatosCobroValidados, DecisionConfirmacion, type DecisionConfirmacionValidada, EventoCarritoEntrada, type FacturaDetalle, type FacturaEmitida,
  FiltroConfirmaciones, type PagoPorConfirmar, type Previsualizacion, SolicitudPrevisualizacion, type SolicitudPrevisualizacionValidada, type VentasTurno,
} from '@nohemi/contracts';
import type { FastifyRequest } from 'fastify';
import { desenvolver } from '../../../comun/errores/excepcion-dominio';
import { ValidacionZod } from '../../../comun/http/validacion-zod.pipe';
import type { SesionUsuario } from '../../identidad/dominio/sesion';
import { RequiereAlgunPermiso, RequierePermiso, SesionActual } from '../../identidad/interfaz/decoradores';
import { CobrarVenta } from '../aplicacion/cobrar-venta.caso-uso';
import { ConfirmarPagos } from '../aplicacion/confirmar-pagos.caso-uso';
import { ConsultarVentas } from '../aplicacion/consultar-ventas.caso-uso';

/** RF-14 / RF-18 · Cobro en el POS, tirilla, ventas del turno y confirmación de tesorería. */
@Controller('caja')
export class PosController {
  constructor(
    private readonly cobro: CobrarVenta,
    private readonly ventas: ConsultarVentas,
    private readonly confirmaciones: ConfirmarPagos,
  ) {}

  @Post('cobros/previsualizacion')
  @RequierePermiso('facturacion:crear')
  @HttpCode(200)
  async previsualizar(@Body(new ValidacionZod(SolicitudPrevisualizacion)) d: SolicitudPrevisualizacionValidada, @SesionActual() s: SesionUsuario): Promise<Previsualizacion> {
    return desenvolver(await this.cobro.previsualizar(s, d));
  }

  @Post('cobros')
  @RequierePermiso('facturacion:crear')
  async cobrar(@Body(new ValidacionZod(DatosCobro)) d: DatosCobroValidados, @SesionActual() s: SesionUsuario, @Req() req: FastifyRequest): Promise<FacturaEmitida> {
    return desenvolver(await this.cobro.cobrar(s, d, req.ip));
  }

  @Get('facturas')
  @RequierePermiso('facturacion:crear')
  ventasTurno(@SesionActual() s: SesionUsuario): Promise<VentasTurno> {
    return this.ventas.ventasTurno(s);
  }

  @Get('facturas/:id')
  @RequiereAlgunPermiso('facturacion:leer', 'facturacion:crear')
  async detalle(@Param('id', new ParseUUIDPipe()) id: string, @SesionActual() s: SesionUsuario): Promise<FacturaDetalle> {
    return desenvolver(await this.ventas.detalle(s, id));
  }

  /** CB-07: cada producto retirado del carrito antes de cobrar. */
  @Post('carrito/eventos')
  @RequierePermiso('facturacion:crear')
  @HttpCode(204)
  async eventoCarrito(@Body(new ValidacionZod(EventoCarritoEntrada)) e: EventoCarritoEntrada, @SesionActual() s: SesionUsuario): Promise<void> {
    desenvolver(await this.ventas.eventoCarrito(s, e));
  }

  @Get('confirmaciones')
  @RequierePermiso('caja:aprobar')
  listar(@Query(new ValidacionZod(FiltroConfirmaciones)) f: { estado: 'PENDIENTE' | 'TODAS' }, @SesionActual() s: SesionUsuario): Promise<PagoPorConfirmar[]> {
    return this.confirmaciones.listar(s, f.estado);
  }

  @Post('confirmaciones/:id')
  @RequierePermiso('caja:aprobar')
  @HttpCode(204)
  async decidir(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(DecisionConfirmacion)) d: DecisionConfirmacionValidada,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    desenvolver(await this.confirmaciones.decidir(s, id, d, req.ip));
  }
}