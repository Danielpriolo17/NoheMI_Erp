import { Module } from '@nestjs/common';
import { IdentidadModule } from '../identidad/identidad.module';
import { ConsultarAprobaciones } from './aplicacion/consultar-aprobaciones';
import { ConsumirAprobacion } from './aplicacion/consumir-aprobacion';
import { EmitirAprobacion } from './aplicacion/emitir-aprobacion.caso-uso';
import { InscribirTotp } from './aplicacion/inscribir-totp.caso-uso';
import { APROBACIONES, CIFRADOR, ESTADO_PIN, GENERADOR_QR, SUPERVISORES } from './aplicacion/puertos';
import { VerificadorSupervisor } from './aplicacion/verificador-supervisor';
import { CifradorAesGcm } from './infraestructura/cifrador-aes-gcm';
import { PrismaAprobacionRepositorio } from './infraestructura/prisma-aprobacion.repositorio';
import { PrismaSupervisorRepositorio } from './infraestructura/prisma-supervisor.repositorio';
import { QrGenerador } from './infraestructura/qr.generador';
import { RedisEstadoPin } from './infraestructura/redis-estado-pin';
import { AutorizacionController } from './interfaz/autorizacion.controller';

@Module({
  imports: [IdentidadModule],
  controllers: [AutorizacionController],
  providers: [
    EmitirAprobacion,
    ConsumirAprobacion,
    InscribirTotp,
    ConsultarAprobaciones,
    VerificadorSupervisor,
    { provide: SUPERVISORES, useClass: PrismaSupervisorRepositorio },
    { provide: APROBACIONES, useClass: PrismaAprobacionRepositorio },
    { provide: CIFRADOR, useClass: CifradorAesGcm },
    { provide: ESTADO_PIN, useClass: RedisEstadoPin },
    { provide: GENERADOR_QR, useClass: QrGenerador },
  ],
  // Los módulos de Ventas, Caja y Cartera consumirán aprobaciones (Hitos 3 y 4)
  exports: [ConsumirAprobacion],
})
export class AutorizacionModule {}