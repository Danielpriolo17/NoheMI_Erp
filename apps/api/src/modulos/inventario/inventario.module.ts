import { Module } from '@nestjs/common';
import { AdministrarAjustes } from './aplicacion/administrar-ajustes.caso-uso';
import { ConsultarInventario } from './aplicacion/consultar-inventario';
import { AJUSTES, CONSULTAS_INVENTARIO } from './aplicacion/puertos';
import { PrismaAjustesRepositorio } from './infraestructura/prisma-ajustes.repositorio';
import { PrismaConsultasInventario } from './infraestructura/prisma-consultas-inventario';
import { InventarioController } from './interfaz/inventario.controller';

@Module({
  controllers: [InventarioController],
  providers: [
    ConsultarInventario,
    AdministrarAjustes,
    { provide: CONSULTAS_INVENTARIO, useClass: PrismaConsultasInventario },
    { provide: AJUSTES, useClass: PrismaAjustesRepositorio },
  ],
})
export class InventarioModule {}