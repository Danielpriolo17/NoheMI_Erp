import { Module } from '@nestjs/common';
import { AdministrarTraslados } from './aplicacion/administrar-traslados.caso-uso';
import { AdministrarAjustes } from './aplicacion/administrar-ajustes.caso-uso';
import { ConsultarInventario } from './aplicacion/consultar-inventario';
import { ConsultarSeries } from './aplicacion/consultar-series';
import { GestionarReposicion } from './aplicacion/gestionar-reposicion.caso-uso';
import { AJUSTES, CONSULTAS_INVENTARIO, MERMAS, REPOSICION, SERIES, TRASLADOS } from './aplicacion/puertos';
import { RegistrarMerma } from './aplicacion/registrar-merma.caso-uso';
import { PrismaAjustesRepositorio } from './infraestructura/prisma-ajustes.repositorio';
import { PrismaConsultasInventario } from './infraestructura/prisma-consultas-inventario';
import { PrismaMermasRepositorio } from './infraestructura/prisma-mermas.repositorio';
import { PrismaReposicionRepositorio } from './infraestructura/prisma-reposicion.repositorio';
import { PrismaSeriesRepositorio } from './infraestructura/prisma-series.repositorio';
import { PrismaTrasladosRepositorio } from './infraestructura/prisma-traslados.repositorio';
import { InventarioController } from './interfaz/inventario.controller';
import { TrasladosController } from './interfaz/traslados.controller';

@Module({
  controllers: [InventarioController, TrasladosController],
  providers: [
    ConsultarInventario,
    AdministrarAjustes,
    GestionarReposicion,
    RegistrarMerma,
    ConsultarSeries,
    AdministrarTraslados,
    { provide: TRASLADOS, useClass: PrismaTrasladosRepositorio },
    { provide: CONSULTAS_INVENTARIO, useClass: PrismaConsultasInventario },
    { provide: AJUSTES, useClass: PrismaAjustesRepositorio },
    { provide: REPOSICION, useClass: PrismaReposicionRepositorio },
    { provide: MERMAS, useClass: PrismaMermasRepositorio },
    { provide: SERIES, useClass: PrismaSeriesRepositorio },
  ],
})
export class InventarioModule {}
