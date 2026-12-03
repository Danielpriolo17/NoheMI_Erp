import { Global, Module } from '@nestjs/common';
import { RELOJ, relojSistema } from '../comun/tiempo/reloj';
import { ENTORNO, cargarEntorno } from './entorno';

@Global()
@Module({
  providers: [
    { provide: ENTORNO, useFactory: () => cargarEntorno() },
    { provide: RELOJ, useValue: relojSistema },
  ],
  exports: [ENTORNO, RELOJ],
})
export class ConfigModule {}