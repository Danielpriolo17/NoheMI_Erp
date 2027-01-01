import { Module } from '@nestjs/common';
import { QR_SALIDA } from '../entregas/aplicacion/validar-porteria.caso-uso';
import { QrSalidaGenerador } from '../entregas/infraestructura/qr-salida.generador';
import { AdministrarFlota } from './aplicacion/administrar-flota.caso-uso';
import { PlanearRutas } from './aplicacion/planear-ruta.caso-uso';
import { DESPACHOS } from './aplicacion/puertos';
import { PrismaDespachosRepositorio } from './infraestructura/prisma-despachos.repositorio';
import { DespachosController } from './interfaz/despachos.controller';

/** Módulo 3 · Despachos: zonas, vehículos y planillas de ruta (RF-16). */
@Module({
  controllers: [DespachosController],
  providers: [
    AdministrarFlota,
    PlanearRutas,
    { provide: DESPACHOS, useClass: PrismaDespachosRepositorio },
    { provide: QR_SALIDA, useClass: QrSalidaGenerador },
  ],
})
export class DespachosModule {}