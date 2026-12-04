import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { CambiarClave } from './aplicacion/cambiar-clave.caso-uso';
import { CerrarSesion } from './aplicacion/cerrar-sesion.caso-uso';
import { IniciarSesion } from './aplicacion/iniciar-sesion.caso-uso';
import { CLAVES, GENERADOR_HASH, HASHER, SESIONES, USUARIOS } from './aplicacion/puertos';
import { Argon2Hasher } from './infraestructura/argon2.hasher';
import { PrismaClaveRepositorio } from './infraestructura/prisma-clave.repositorio';
import { PrismaUsuarioRepositorio } from './infraestructura/prisma-usuario.repositorio';
import { RedisAlmacenSesiones } from './infraestructura/redis-sesiones.almacen';
import { AuthController } from './interfaz/auth.controller';
import { EnmascararInterceptor } from './interfaz/enmascarar.interceptor';
import { OrigenGuard, PermisosGuard, SesionGuard } from './interfaz/guards';
import { RolesController } from './interfaz/roles.controller';

@Module({
  controllers: [AuthController, RolesController],
  providers: [
    IniciarSesion,
    CerrarSesion,
    CambiarClave,
    Argon2Hasher,
    { provide: USUARIOS, useClass: PrismaUsuarioRepositorio },
    { provide: CLAVES, useClass: PrismaClaveRepositorio },
    { provide: SESIONES, useClass: RedisAlmacenSesiones },
    { provide: HASHER, useExisting: Argon2Hasher },
    { provide: GENERADOR_HASH, useExisting: Argon2Hasher },
    // El orden de registro es el orden de ejecución: origen → sesión → permisos
    { provide: APP_GUARD, useClass: OrigenGuard },
    { provide: APP_GUARD, useClass: SesionGuard },
    { provide: APP_GUARD, useClass: PermisosGuard },
    { provide: APP_INTERCEPTOR, useClass: EnmascararInterceptor },
  ],
  exports: [SESIONES, HASHER],
})
export class IdentidadModule {}