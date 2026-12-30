import { Module } from '@nestjs/common';
import { AutorizacionModule } from '../autorizacion/autorizacion.module';
import { AdministrarClientes } from './aplicacion/administrar-clientes.caso-uso';
import { AdministrarCotizaciones } from './aplicacion/administrar-cotizaciones.caso-uso';
import { AdministrarPrecios } from './aplicacion/administrar-precios.caso-uso';
import { AdministrarPreventas } from './aplicacion/administrar-preventas.caso-uso';
import { ConsultarCredito } from './aplicacion/consultar-credito.caso-uso';
import { ConvertirCotizacion } from './aplicacion/convertir-cotizacion.caso-uso';
import { LiberarReservasVencidas } from './aplicacion/liberar-reservas.servicio';
import { LiquidarPrecios } from './aplicacion/liquidar-precios.caso-uso';
import { CLIENTES, PRECIOS } from './aplicacion/puertos';
import { COTIZACIONES } from './aplicacion/puertos-cotizaciones';
import { PREVENTAS } from './aplicacion/puertos-preventas';
import { ReporteConversionCotizaciones } from './aplicacion/reporte-conversion.caso-uso';
import { VencerPreventas } from './aplicacion/vencer-preventas.servicio';
import { PrismaClientesRepositorio } from './infraestructura/prisma-clientes.repositorio';
import { PrismaCotizacionesRepositorio } from './infraestructura/prisma-cotizaciones.repositorio';
import { PrismaPreciosRepositorio } from './infraestructura/prisma-precios.repositorio';
import { PrismaPreventasRepositorio } from './infraestructura/prisma-preventas.repositorio';
import { ClientesController } from './interfaz/clientes.controller';
import { CotizacionesController } from './interfaz/cotizaciones.controller';
import { PreciosController } from './interfaz/precios.controller';
import { PreventasController } from './interfaz/preventas.controller';

/** Módulo 3 · Ventas y POS (RF-12 – RF-17). */
@Module({
  imports: [AutorizacionModule],
  controllers: [PreciosController, ClientesController, CotizacionesController, PreventasController],
  providers: [
    AdministrarPrecios,
    LiquidarPrecios,
    AdministrarClientes,
    ConsultarCredito,
    AdministrarCotizaciones,
    ConvertirCotizacion,
    ReporteConversionCotizaciones,
    LiberarReservasVencidas,
    AdministrarPreventas,
    VencerPreventas,
    { provide: PRECIOS, useClass: PrismaPreciosRepositorio },
    { provide: CLIENTES, useClass: PrismaClientesRepositorio },
    { provide: COTIZACIONES, useClass: PrismaCotizacionesRepositorio },
    { provide: PREVENTAS, useClass: PrismaPreventasRepositorio },
  ],
    // Caja (Hito 3.3-B) cobra con la misma liquidación, el mismo crédito y los tickets de preventa
  exports: [LiquidarPrecios, ConsultarCredito, PREVENTAS],
})
export class VentasModule {}