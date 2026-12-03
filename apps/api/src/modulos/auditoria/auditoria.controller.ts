import { Controller, Get, Inject } from '@nestjs/common';
import { RequierePermiso } from '../identidad/interfaz/decoradores';
import { AUDITORIA, type RegistroAuditoria } from './auditoria.puerto';

@Controller('auditoria')
export class AuditoriaController {
  constructor(@Inject(AUDITORIA) private readonly auditoria: RegistroAuditoria) {}

  /** RF-30: recalcula la cadena SHA-256 completa y reporta el primer eslabón alterado. */
  @Get('verificacion')
  @RequierePermiso('auditoria:leer')
  verificar() {
    return this.auditoria.verificarCadena();
  }
}