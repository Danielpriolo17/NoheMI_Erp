import { Module } from '@nestjs/common';
import { AdministrarNumeracion } from './aplicacion/administrar-numeracion.caso-uso';
import { CalendarioFiscal } from './aplicacion/calendario-fiscal';
import { ConsultarFiscal } from './aplicacion/consultar-fiscal';
import { EmisorNumeracion } from './aplicacion/emisor-numeracion';
import { FISCAL_LECTURA, UNIDAD_TRABAJO_FISCAL } from './aplicacion/puertos';
import { PrismaFiscalLectura, PrismaUnidadTrabajoFiscal } from './infraestructura/prisma-fiscal.repositorio';
import { FiscalController } from './interfaz/fiscal.controller';

@Module({
  controllers: [FiscalController],
  providers: [
    AdministrarNumeracion,
    ConsultarFiscal,
    CalendarioFiscal,
    EmisorNumeracion,
    { provide: FISCAL_LECTURA, useClass: PrismaFiscalLectura },
    { provide: UNIDAD_TRABAJO_FISCAL, useClass: PrismaUnidadTrabajoFiscal },
  ],
  // La facturación (Hito 3) numera sus documentos con EmisorNumeracion dentro de su transacción
  exports: [EmisorNumeracion, UNIDAD_TRABAJO_FISCAL],
})
export class FiscalModule {}