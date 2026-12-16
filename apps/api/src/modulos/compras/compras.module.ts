import { Module } from '@nestjs/common';
import { AdministrarOrdenesCompra } from './aplicacion/administrar-ordenes-compra.caso-uso';
import { AdministrarProveedores } from './aplicacion/administrar-proveedores.caso-uso';
import { ORDENES_COMPRA, PROVEEDORES } from './aplicacion/puertos';
import { PrismaOrdenesCompraRepositorio } from './infraestructura/prisma-ordenes-compra.repositorio';
import { PrismaProveedoresRepositorio } from './infraestructura/prisma-proveedores.repositorio';
import { ComprasController } from './interfaz/compras.controller';

/** RF-08 · Compras: proveedores y órdenes de compra (la recepción ciega llega en el Hito 2.3-B). */
@Module({
  controllers: [ComprasController],
  providers: [
    AdministrarProveedores,
    AdministrarOrdenesCompra,
    { provide: PROVEEDORES, useClass: PrismaProveedoresRepositorio },
    { provide: ORDENES_COMPRA, useClass: PrismaOrdenesCompraRepositorio },
  ],
})
export class ComprasModule {}
