import { Module } from '@nestjs/common';
import { InventarioModule } from '../inventario/inventario.module';
import { AdministrarAlistamiento } from './aplicacion/administrar-alistamiento.caso-uso';
import { AdministrarCustodia } from './aplicacion/administrar-custodia.caso-uso';
import { ENTREGAS } from './aplicacion/puertos';
import { QR_SALIDA, ValidarPorteria } from './aplicacion/validar-porteria.caso-uso';
import { PrismaEntregasRepositorio } from './infraestructura/prisma-entregas.repositorio';
import { QrSalidaGenerador } from './infraestructura/qr-salida.generador';
import { EntregasController } from './interfaz/entregas.controller';

/** Módulo 3 · Entregas: alistamiento, portería y custodia (RF-15, CB-02, CB-07). */
@Module({
  imports: [InventarioModule],
  controllers: [EntregasController],
  providers: [
    AdministrarAlistamiento,
    ValidarPorteria,
    AdministrarCustodia,
    { provide: ENTREGAS, useClass: PrismaEntregasRepositorio },
    { provide: QR_SALIDA, useClass: QrSalidaGenerador },
  ],
})
export class EntregasModule {}