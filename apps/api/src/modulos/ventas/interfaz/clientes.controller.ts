import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Req } from '@nestjs/common';
import {
  type ClienteDetalle, ConsultaCredito, CondicionesCliente, type CondicionesClienteValidadas, EdicionAutorizado, type EdicionAutorizadoValidado, EdicionCliente,
  type EdicionClienteValidada, EdicionObra, type EdicionObraValidada, FiltroClientes, type FiltroClientesValidado, type IdClienteCreado, type IdCreado, type ListaClientes,
  MotivoBloqueo, NuevaObra, type NuevaObraValidada, NuevoAutorizado, type NuevoAutorizadoValidado, NuevoCliente, type NuevoClienteValidado, type OpcionesClientes,
  type ValidacionCredito,
} from '@nohemi/contracts';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { desenvolver } from '../../../comun/errores/excepcion-dominio';
import { ValidacionZod } from '../../../comun/http/validacion-zod.pipe';
import type { SesionUsuario } from '../../identidad/dominio/sesion';
import { RequiereAlgunPermiso, RequierePermiso, SesionActual } from '../../identidad/interfaz/decoradores';
import { AdministrarClientes } from '../aplicacion/administrar-clientes.caso-uso';
import { ConsultarCredito } from '../aplicacion/consultar-credito.caso-uso';

/** Consultan clientes quienes cotizan, facturan o llevan la cartera. */
const LEER = ['cotizaciones:leer', 'facturacion:leer', 'finanzas:leer'] as const;
/** La ficha la modifican quien cotiza o factura (sobre sus clientes) y cartera; el caso de uso aplica el alcance. */
const EDITAR_FICHA = ['cotizaciones:editar', 'facturacion:crear', 'finanzas:editar'] as const;

/**
 * RF-12 · Clientes y cupos de crédito («3. Cotizaciones y preventa» y «5. Cartera» de la matriz
 * RBAC): ficha, obras, personas autorizadas, condiciones comerciales, bloqueos y validación
 * del cupo en tiempo real.
 */
@Controller('ventas/clientes')
export class ClientesController {
  constructor(
    private readonly clientes: AdministrarClientes,
    private readonly credito: ConsultarCredito,
  ) {}

  @Get('opciones')
  @RequiereAlgunPermiso(...LEER)
  opciones(@SesionActual() s: SesionUsuario): Promise<OpcionesClientes> {
    return this.clientes.opciones(s);
  }

  @Get()
  @RequiereAlgunPermiso(...LEER)
  listar(@Query(new ValidacionZod(FiltroClientes)) f: FiltroClientesValidado): Promise<ListaClientes> {
    return this.clientes.listar(f);
  }

  @Post()
  @RequiereAlgunPermiso('cotizaciones:crear', 'facturacion:crear', 'finanzas:editar')
  async crear(@Body(new ValidacionZod(NuevoCliente)) d: NuevoClienteValidado, @SesionActual() s: SesionUsuario, @Req() req: FastifyRequest): Promise<IdClienteCreado> {
    return desenvolver(await this.clientes.crear(s, d, req.ip));
  }

  @Get(':id')
  @RequiereAlgunPermiso(...LEER)
  async detalle(@Param('id', new ParseUUIDPipe()) id: string, @SesionActual() s: SesionUsuario): Promise<ClienteDetalle> {
    return desenvolver(await this.clientes.detalle(s, id));
  }

  @Put(':id')
  @RequiereAlgunPermiso(...EDITAR_FICHA)
  @HttpCode(204)
  async editar(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(EdicionCliente)) d: EdicionClienteValidada,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    desenvolver(await this.clientes.editar(s, id, d, req.ip));
  }

  @Put(':id/condiciones')
  @RequierePermiso('finanzas:editar')
  @HttpCode(204)
  async condiciones(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(CondicionesCliente)) d: CondicionesClienteValidadas,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    desenvolver(await this.clientes.condiciones(s, id, d, req.ip));
  }

  @Post(':id/bloqueo')
  @RequierePermiso('finanzas:editar')
  @HttpCode(204)
  async bloquear(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(MotivoBloqueo)) d: MotivoBloqueo,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    desenvolver(await this.clientes.bloquear(s, id, d.motivo, req.ip));
  }

  @Post(':id/desbloqueo')
  @RequierePermiso('finanzas:aprobar')
  @HttpCode(204)
  async desbloquear(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(MotivoBloqueo)) d: MotivoBloqueo,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    desenvolver(await this.clientes.desbloquear(s, id, d.motivo, req.ip));
  }

  @Get(':id/credito')
  @RequiereAlgunPermiso(...LEER)
  async consultarCredito(@Param('id', new ParseUUIDPipe()) id: string, @Query(new ValidacionZod(ConsultaCredito)) q: z.output<typeof ConsultaCredito>): Promise<ValidacionCredito> {
    return desenvolver(await this.credito.ejecutar(id, q.monto));
  }

  @Post(':id/obras')
  @RequiereAlgunPermiso(...EDITAR_FICHA)
  async crearObra(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(NuevaObra)) d: NuevaObraValidada,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<IdCreado> {
    return desenvolver(await this.clientes.crearObra(s, id, d, req.ip));
  }

  @Put(':id/obras/:obraId')
  @RequiereAlgunPermiso(...EDITAR_FICHA)
  @HttpCode(204)
  async editarObra(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('obraId', new ParseUUIDPipe()) obraId: string,
    @Body(new ValidacionZod(EdicionObra)) d: EdicionObraValidada,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    desenvolver(await this.clientes.editarObra(s, id, obraId, d, req.ip));
  }

  @Post(':id/autorizados')
  @RequiereAlgunPermiso(...EDITAR_FICHA)
  async crearAutorizado(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(NuevoAutorizado)) d: NuevoAutorizadoValidado,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<IdCreado> {
    return desenvolver(await this.clientes.crearAutorizado(s, id, d, req.ip));
  }

  @Put(':id/autorizados/:autorizadoId')
  @RequiereAlgunPermiso(...EDITAR_FICHA)
  @HttpCode(204)
  async editarAutorizado(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('autorizadoId', new ParseUUIDPipe()) autorizadoId: string,
    @Body(new ValidacionZod(EdicionAutorizado)) d: EdicionAutorizadoValidado,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<void> {
    desenvolver(await this.clientes.editarAutorizado(s, id, autorizadoId, d, req.ip));
  }
}