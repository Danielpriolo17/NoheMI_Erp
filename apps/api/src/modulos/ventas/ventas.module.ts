import { Module } from '@nestjs/common';
import { AdministrarPrecios } from './aplicacion/administrar-precios.caso-uso';
import { LiquidarPrecios } from './aplicacion/liquidar-precios.caso-uso';
import { PRECIOS } from './aplicacion/puertos';
import { PrismaPreciosRepositorio } from './infraestructura/prisma-precios.repositorio';
import { PreciosController } from './interfaz/precios.controller';

/** Módulo 3 · Ventas y POS (RF-12 – RF-17). */
@Module({
  controllers: [PreciosController],
  providers: [AdministrarPrecios, LiquidarPrecios, { provide: PRECIOS, useClass: PrismaPreciosRepositorio }],
  exports: [LiquidarPrecios],
})
export class VentasModule {}