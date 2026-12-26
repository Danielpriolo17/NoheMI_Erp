import { Module } from '@nestjs/common';
import { AdministrarClientes } from './aplicacion/administrar-clientes.caso-uso';
import { AdministrarPrecios } from './aplicacion/administrar-precios.caso-uso';
import { ConsultarCredito } from './aplicacion/consultar-credito.caso-uso';
import { LiquidarPrecios } from './aplicacion/liquidar-precios.caso-uso';
import { CLIENTES, PRECIOS } from './aplicacion/puertos';
import { PrismaClientesRepositorio } from './infraestructura/prisma-clientes.repositorio';
import { PrismaPreciosRepositorio } from './infraestructura/prisma-precios.repositorio';
import { ClientesController } from './interfaz/clientes.controller';
import { PreciosController } from './interfaz/precios.controller';

/** Módulo 3 · Ventas y POS (RF-12 – RF-17). */
@Module({
  controllers: [PreciosController, ClientesController],
  providers: [
    AdministrarPrecios,
    LiquidarPrecios,
    AdministrarClientes,
    ConsultarCredito,
    { provide: PRECIOS, useClass: PrismaPreciosRepositorio },
    { provide: CLIENTES, useClass: PrismaClientesRepositorio },
  ],
  exports: [LiquidarPrecios, ConsultarCredito],
})
export class VentasModule {}