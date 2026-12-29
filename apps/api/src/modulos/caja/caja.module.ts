import { Module } from '@nestjs/common';
import { AutorizacionModule } from '../autorizacion/autorizacion.module';
import { AdministrarTurnos } from './aplicacion/administrar-turnos.caso-uso';
import { TURNOS } from './aplicacion/puertos';
import { PrismaTurnosRepositorio } from './infraestructura/prisma-turnos.repositorio';
import { CajaController } from './interfaz/caja.controller';

/** Módulo 4 · Caja y Tesorería (RF-18 en adelante). */
@Module({
  imports: [AutorizacionModule],
  controllers: [CajaController],
  providers: [AdministrarTurnos, { provide: TURNOS, useClass: PrismaTurnosRepositorio }],
})
export class CajaModule {}