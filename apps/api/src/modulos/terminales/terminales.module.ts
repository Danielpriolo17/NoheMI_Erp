import { Module } from '@nestjs/common';
import { AdministrarTerminales } from './aplicacion/administrar-terminales.caso-uso';
import { TERMINALES } from './aplicacion/puertos';
import { PrismaTerminalesRepositorio } from './infraestructura/prisma-terminales.repositorio';
import { TerminalesController } from './interfaz/terminales.controller';

@Module({
  controllers: [TerminalesController],
  providers: [AdministrarTerminales, { provide: TERMINALES, useClass: PrismaTerminalesRepositorio }],
})
export class TerminalesModule {}