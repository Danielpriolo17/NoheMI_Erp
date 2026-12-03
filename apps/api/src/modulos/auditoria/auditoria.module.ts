import { Global, Module } from '@nestjs/common';
import { AuditoriaController } from './auditoria.controller';
import { AuditoriaPrisma } from './auditoria.prisma';
import { AUDITORIA } from './auditoria.puerto';

@Global()
@Module({
  controllers: [AuditoriaController],
  providers: [{ provide: AUDITORIA, useClass: AuditoriaPrisma }],
  exports: [AUDITORIA],
})
export class AuditoriaModule {}