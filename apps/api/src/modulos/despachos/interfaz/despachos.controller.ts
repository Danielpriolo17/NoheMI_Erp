import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Req } from '@nestjs/common';
import {
  AnulacionRuta, CambioRuta, type CambioRutaValidado, DatosVehiculo, type DatosVehiculoValidados, DatosZona, type DatosZonaValidados, FiltroPendientes,
  type FiltroPendientesValidado, FiltroRutas, type FiltroRutasValidado, type ListaRutas, type ManifiestoRuta, NuevaRuta, type NuevaRutaValidada, type OpcionesDespacho,
  type PendientesDespacho, type RutaDetalle, type Vehiculo, type Zona,
} from '@nohemi/contracts';
import type { FastifyRequest } from 'fastify';
import { desenvolver } from '../../../comun/errores/excepcion-dominio';
import { ValidacionZod } from '../../../comun/http/validacion-zod.pipe';
import type { SesionUsuario } from '../../identidad/dominio/sesion';
import { RequierePermiso, SesionActual } from '../../identidad/interfaz/decoradores';
import { AdministrarFlota } from '../aplicacion/administrar-flota.caso-uso';
import { PlanearRutas } from '../aplicacion/planear-ruta.caso-uso';

/** RF-16 · Zonas, vehículos, domicilios por despachar y planillas de ruta. Planea quien crea despachos. */
@Controller('despachos')
export class DespachosController {
  constructor(
    private readonly flota: AdministrarFlota,
    private readonly rutas: PlanearRutas,
  ) {}

  @Get('opciones')
  @RequierePermiso('despachos:leer')
  opciones(@SesionActual() s: SesionUsuario): Promise<OpcionesDespacho> {
    return this.flota.opciones(s);
  }

  @Get('zonas')
  @RequierePermiso('despachos:leer')
  zonas(): Promise<Zona[]> {
    return this.flota.zonas();
  }

  @Post('zonas')
  @RequierePermiso('despachos:crear')
  async crearZona(@Body(new ValidacionZod(DatosZona)) d: DatosZonaValidados, @SesionActual() s: SesionUsuario, @Req() req: FastifyRequest): Promise<Zona> {
    return desenvolver(await this.flota.guardarZona(s, null, d, req.ip));
  }

  @Put('zonas/:id')
  @RequierePermiso('despachos:crear')
  async editarZona(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(DatosZona)) d: DatosZonaValidados,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<Zona> {
    return desenvolver(await this.flota.guardarZona(s, id, d, req.ip));
  }

  @Get('vehiculos')
  @RequierePermiso('despachos:leer')
  vehiculos(): Promise<Vehiculo[]> {
    return this.flota.vehiculos();
  }

  @Post('vehiculos')
  @RequierePermiso('despachos:crear')
  async crearVehiculo(@Body(new ValidacionZod(DatosVehiculo)) d: DatosVehiculoValidados, @SesionActual() s: SesionUsuario, @Req() req: FastifyRequest): Promise<Vehiculo> {
    return desenvolver(await this.flota.guardarVehiculo(s, null, d, req.ip));
  }

  @Put('vehiculos/:id')
  @RequierePermiso('despachos:crear')
  async editarVehiculo(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(DatosVehiculo)) d: DatosVehiculoValidados,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<Vehiculo> {
    return desenvolver(await this.flota.guardarVehiculo(s, id, d, req.ip));
  }

  @Get('pendientes')
  @RequierePermiso('despachos:crear')
  pendientes(@Query(new ValidacionZod(FiltroPendientes)) f: FiltroPendientesValidado, @SesionActual() s: SesionUsuario): Promise<PendientesDespacho> {
    return this.rutas.pendientes(s, f);
  }

  @Get('rutas')
  @RequierePermiso('despachos:leer')
  listar(@Query(new ValidacionZod(FiltroRutas)) f: FiltroRutasValidado, @SesionActual() s: SesionUsuario): Promise<ListaRutas> {
    return this.rutas.listar(s, f);
  }

  @Post('rutas')
  @RequierePermiso('despachos:crear')
  async crear(@Body(new ValidacionZod(NuevaRuta)) d: NuevaRutaValidada, @SesionActual() s: SesionUsuario, @Req() req: FastifyRequest): Promise<RutaDetalle> {
    return desenvolver(await this.rutas.crear(s, d, req.ip));
  }

  @Get('rutas/:id')
  @RequierePermiso('despachos:leer')
  async detalle(@Param('id', new ParseUUIDPipe()) id: string, @SesionActual() s: SesionUsuario): Promise<RutaDetalle> {
    return desenvolver(await this.rutas.detalle(s, id));
  }

  @Put('rutas/:id')
  @RequierePermiso('despachos:crear')
  async cambiar(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(CambioRuta)) d: CambioRutaValidado,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<RutaDetalle> {
    return desenvolver(await this.rutas.cambiar(s, id, d, req.ip));
  }

  @Get('rutas/:id/manifiesto')
  @RequierePermiso('despachos:leer')
  async manifiesto(@Param('id', new ParseUUIDPipe()) id: string, @SesionActual() s: SesionUsuario): Promise<ManifiestoRuta> {
    return desenvolver(await this.rutas.manifiesto(s, id));
  }

  @Post('rutas/:id/cargue')
  @RequierePermiso('despachos:crear')
  @HttpCode(200)
  async cargue(@Param('id', new ParseUUIDPipe()) id: string, @SesionActual() s: SesionUsuario, @Req() req: FastifyRequest): Promise<RutaDetalle> {
    return desenvolver(await this.rutas.confirmarCargue(s, id, req.ip));
  }

  @Post('rutas/:id/planeacion')
  @RequierePermiso('despachos:crear')
  @HttpCode(200)
  async planeacion(@Param('id', new ParseUUIDPipe()) id: string, @SesionActual() s: SesionUsuario, @Req() req: FastifyRequest): Promise<RutaDetalle> {
    return desenvolver(await this.rutas.volverAPlanear(s, id, req.ip));
  }

  @Post('rutas/:id/anulacion')
  @RequierePermiso('despachos:crear')
  @HttpCode(200)
  async anular(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body(new ValidacionZod(AnulacionRuta)) d: AnulacionRuta,
    @SesionActual() s: SesionUsuario,
    @Req() req: FastifyRequest,
  ): Promise<RutaDetalle> {
    return desenvolver(await this.rutas.anular(s, id, d.motivo, req.ip));
  }
}