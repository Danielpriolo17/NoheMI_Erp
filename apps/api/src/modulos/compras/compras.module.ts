import { Module } from '@nestjs/common';
import { AdministrarOrdenesCompra } from './aplicacion/administrar-ordenes-compra.caso-uso';
import { AdministrarProveedores } from './aplicacion/administrar-proveedores.caso-uso';
import { ORDENES_COMPRA, PROVEEDORES, RECEPCIONES } from './aplicacion/puertos';
import { RecibirMercancia } from './aplicacion/recibir-mercancia.caso-uso';
import { PrismaOrdenesCompraRepositorio } from './infraestructura/prisma-ordenes-compra.repositorio';
import { PrismaProveedoresRepositorio } from './infraestructura/prisma-proveedores.repositorio';
import { PrismaRecepcionesRepositorio } from './infraestructura/prisma-recepciones.repositorio';
import { ComprasController } from './interfaz/compras.controller';

/** RF-08 · Compras: proveedores, órdenes de compra y recepción ciega con acta y causación en CxP. */
@Module({
  controllers: [ComprasController],
  providers: [
    AdministrarProveedores,
    AdministrarOrdenesCompra,
    RecibirMercancia,
    { provide: RECEPCIONES, useClass: PrismaRecepcionesRepositorio },
    { provide: PROVEEDORES, useClass: PrismaProveedoresRepositorio },
    { provide: ORDENES_COMPRA, useClass: PrismaOrdenesCompraRepositorio },
  ],
})
export class ComprasModule {}