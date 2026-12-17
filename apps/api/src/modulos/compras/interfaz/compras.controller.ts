import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Req } from '@nestjs/common';
import {
  AprobacionRecepcion, type AprobacionRecepcionValidada, FiltroRecepciones, type ListaRecepciones, NuevaRecepcion, type NuevaRecepcionValidada,
  type RecepcionDetalle, type RecepcionRegistrada, RechazoRecepcion,
  DatosOrdenCompra, type DatosOrdenCompraValidados, EdicionProveedor, type EdicionProveedorValidada, FiltroLineasSugeridas, FiltroOrdenesCompra,
  FiltroProveedores, type IdOcCreada, type IdProveedorCreado, type LineaSugerida, type ListaOrdenesCompra, type ListaProveedores, MotivoOc,
  NuevoProveedor, type NuevoProveedorValidado, type OcDetalle, type ProveedorDetalle,
} from '@nohemi/contracts';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { desenvolver } from '../../../comun/errores/excepcion-dominio';
import { ValidacionZod } from '../../../comun/http/validacion-zod.pipe';
import type { SesionUsuario } from '../../identidad/dominio/sesion';
import { Enmascarar, RequierePermiso, SesionActual } from '../../identidad/interfaz/decoradores';
import { AdministrarOrdenesCompra } from '../aplicacion/administrar-ordenes-compra.caso-uso';
import { AdministrarProveedores } from '../aplicacion/administrar-proveedores.caso-uso';
import { RecibirMercancia } from '../aplicacion/recibir-mercancia.caso-uso';

/** RBAC por campo: costos pactados, descuentos y totales de compra. */
const COSTOS = {
  'campo:ver_costos': ['total', 'subtotal', 'impuestos', 'costoUnitario', 'descuentoPct', 'valorImpuesto', 'ultimoCosto', 'costoBase', 'origenCosto'],
} as const;
/** Recepción: costos de entrada, gastos, CPP, márgenes y la cuenta por pagar. */
const COSTOS_RECEPCION = {
  'campo:ver_costos': ['total', 'valorFlete', 'valorSeguro', 'costoOcBase', 'costoEntradaBase', 'costos', 'cuentaPorPagar'],
} as const;

/** RF-08 · Proveedores y órdenes de compra. */
@Controller('compras')
export class ComprasController {
  constructor(
    private readonly proveedores: AdministrarProveedores,
    private readonly ordenes: AdministrarOrdenesCompra,
    private readonly recepciones: RecibirMercancia,
  ) {}

  // — Recepción ciega (RF-08, CB-07 barrera 1) —

  @Get('recepciones')
  @RequierePermiso('recepcion:leer')
  @Enmascarar(COSTOS_RECEPCION)
  listarRecepciones(@Query(new ValidacionZod(FiltroRecepciones)) f: z.output<typeof FiltroRecepciones>, @SesionActual() s: SesionUsuario): Promise<ListaRecepciones> {
    return this.recepciones.listar(s, f);
  }

  @Get('recepciones/:id')
  @RequierePermiso('recepcion:leer')
  @Enmascarar(COSTOS_RECEPCION)
  async recepcion(@Param('id', new ParseUUIDPipe()) id: string, @SesionActual() s: SesionUsuario): Promise<RecepcionDetalle> {
    return desenvolver(await this.recepciones.detalle(s, id));
  }

  @Post('recepciones')
  @RequierePermiso('recepcion:crear')
  async registrarRecepcion(
    @Body(new ValidacionZod(NuevaRecepcion)) d: NuevaRecepcionValidada,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<RecepcionRegistrada> {
    return desenvolver(await this.recepciones.registrar(s, d, req.ip));
  }

  @Post('recepciones/:id/aprobar')
  @RequierePermiso('recepcion:aprobar')
  @HttpCode(204)
  async aprobarRecepcion(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(AprobacionRecepcion)) d: AprobacionRecepcionValidada,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    desenvolver(await this.recepciones.aprobar(s, id, d, req.ip));
  }

  @Post('recepciones/:id/rechazar')
  @RequierePermiso('recepcion:anular')
  @HttpCode(204)
  async rechazarRecepcion(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(RechazoRecepcion)) d: z.output<typeof RechazoRecepcion>,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    desenvolver(await this.recepciones.rechazar(s, id, d.motivo, req.ip));
  }

  // — Proveedores —

  @Get('proveedores')
  @RequierePermiso('compras:leer')
  listarProveedores(@Query(new ValidacionZod(FiltroProveedores)) f: z.output<typeof FiltroProveedores>): Promise<ListaProveedores> {
    return this.proveedores.listar(f);
  }

  @Get('proveedores/:id')
  @RequierePermiso('compras:leer')
  @Enmascarar(COSTOS)
  async proveedor(@Param('id', new ParseUUIDPipe()) id: string): Promise<ProveedorDetalle> {
    return desenvolver(await this.proveedores.detalle(id));
  }

  @Post('proveedores')
  @RequierePermiso('compras:crear')
  async crearProveedor(
    @Body(new ValidacionZod(NuevoProveedor)) d: NuevoProveedorValidado,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<IdProveedorCreado> {
    return desenvolver(await this.proveedores.crear(s, d, req.ip));
  }

  @Put('proveedores/:id')
  @RequierePermiso('compras:editar')
  @HttpCode(204)
  async editarProveedor(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(EdicionProveedor)) d: EdicionProveedorValidada,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    desenvolver(await this.proveedores.editar(s, id, d, req.ip));
  }

  // — Órdenes de compra —

  @Get('lineas-sugeridas')
  @RequierePermiso('compras:crear')
  @Enmascarar(COSTOS)
  lineasSugeridas(@Query(new ValidacionZod(FiltroLineasSugeridas)) f: z.output<typeof FiltroLineasSugeridas>): Promise<LineaSugerida[]> {
    return this.ordenes.lineasSugeridas(f.proveedorId, f.productoIds);
  }

  @Get('ordenes')
  @RequierePermiso('compras:leer')
  @Enmascarar(COSTOS)
  listarOrdenes(@Query(new ValidacionZod(FiltroOrdenesCompra)) f: z.output<typeof FiltroOrdenesCompra>, @SesionActual() s: SesionUsuario): Promise<ListaOrdenesCompra> {
    return this.ordenes.listar(s, f);
  }

  @Get('ordenes/:id')
  @RequierePermiso('compras:leer')
  @Enmascarar(COSTOS)
  async orden(@Param('id', new ParseUUIDPipe()) id: string, @SesionActual() s: SesionUsuario): Promise<OcDetalle> {
    return desenvolver(await this.ordenes.detalle(s, id));
  }

  @Post('ordenes')
  @RequierePermiso('compras:crear')
  async crearOrden(
    @Body(new ValidacionZod(DatosOrdenCompra)) d: DatosOrdenCompraValidados,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<IdOcCreada> {
    return desenvolver(await this.ordenes.crear(s, d, req.ip));
  }

  @Put('ordenes/:id')
  @RequierePermiso('compras:editar')
  @HttpCode(204)
  async editarOrden(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(DatosOrdenCompra)) d: DatosOrdenCompraValidados,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    desenvolver(await this.ordenes.editar(s, id, d, req.ip));
  }

  @Post('ordenes/:id/aprobar')
  @RequierePermiso('compras:aprobar')
  @HttpCode(204)
  async aprobarOrden(@Param('id', new ParseUUIDPipe()) id: string, @SesionActual() s: SesionUsuario, @Req() req: FastifyRequest): Promise<void> {
    desenvolver(await this.ordenes.aprobar(s, id, req.ip));
  }

  @Post('ordenes/:id/anular')
  @RequierePermiso('compras:anular')
  @HttpCode(204)
  async anularOrden(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(MotivoOc)) d: z.output<typeof MotivoOc>,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    desenvolver(await this.ordenes.anular(s, id, d.motivo, req.ip));
  }

  @Post('ordenes/:id/cerrar')
  @RequierePermiso('compras:editar')
  @HttpCode(204)
  async cerrarOrden(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(MotivoOc)) d: z.output<typeof MotivoOc>,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    desenvolver(await this.ordenes.cerrar(s, id, d.motivo, req.ip));
  }
}