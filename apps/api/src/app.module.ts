import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { FiltroErrores } from './comun/errores/filtro-errores';
import { ConfigModule } from './config/config.module';
import { PrismaModule } from './infra/prisma/prisma.module';
import { RedisModule } from './infra/redis/redis.module';
import { AuditoriaModule } from './modulos/auditoria/auditoria.module';
import { AutorizacionModule } from './modulos/autorizacion/autorizacion.module';
import { CatalogoModule } from './modulos/catalogo/catalogo.module';
import { ComprasModule } from './modulos/compras/compras.module';
import { InventarioModule } from './modulos/inventario/inventario.module';
import { FiscalModule } from './modulos/fiscal/fiscal.module';
import { IdentidadModule } from './modulos/identidad/identidad.module';
import { SaludModule } from './modulos/salud/salud.module';
import { TerminalesModule } from './modulos/terminales/terminales.module';
import { VentasModule } from './modulos/ventas/ventas.module';
import { CajaModule } from './modulos/caja/caja.module';
import { EntregasModule } from './modulos/entregas/entregas.module';
import { DespachosModule } from './modulos/despachos/despachos.module';

@Module({
  imports: [
    ConfigModule,
    PrismaModule,
    RedisModule,
    AuditoriaModule,
    IdentidadModule,
    AutorizacionModule,
    FiscalModule,
    TerminalesModule,
    CatalogoModule,
    InventarioModule,
    ComprasModule,
    VentasModule,
    SaludModule,
    CajaModule,
    EntregasModule,
    DespachosModule,
  ],
  providers: [{ provide: APP_FILTER, useClass: FiltroErrores }],
})
export class AppModule {}