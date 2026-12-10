import { Module } from '@nestjs/common';
import { AdministrarMaestros } from './aplicacion/administrar-maestros.caso-uso';
import { AdministrarProductos } from './aplicacion/administrar-productos.caso-uso';
import { AdministrarRelaciones } from './aplicacion/administrar-relaciones.caso-uso';
import { ConsultarCatalogo } from './aplicacion/consultar-catalogo';
import { MAESTROS, PRODUCTOS, RELACIONES } from './aplicacion/puertos';
import { PrismaMaestrosRepositorio } from './infraestructura/prisma-maestros.repositorio';
import { PrismaProductosRepositorio } from './infraestructura/prisma-productos.repositorio';
import { PrismaRelacionesRepositorio } from './infraestructura/prisma-relaciones.repositorio';
import { CatalogoController } from './interfaz/catalogo.controller';

@Module({
  controllers: [CatalogoController],
  providers: [
    ConsultarCatalogo,
    AdministrarProductos,
    AdministrarMaestros,
    AdministrarRelaciones,
    { provide: MAESTROS, useClass: PrismaMaestrosRepositorio },
    { provide: PRODUCTOS, useClass: PrismaProductosRepositorio },
    { provide: RELACIONES, useClass: PrismaRelacionesRepositorio },
  ],
  // Compras, kardex y ventas consultan el catálogo
  exports: [ConsultarCatalogo],
})
export class CatalogoModule {}