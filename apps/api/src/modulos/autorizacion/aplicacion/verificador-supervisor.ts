import { Inject, Injectable } from '@nestjs/common';
import type { MetodoAutorizacion } from '@nohemi/contracts';
import { type AsyncResult, type DomainError, domainError, err, ok } from '@nohemi/domain-core';
import { RELOJ, type Reloj } from '../../../comun/tiempo/reloj';
import { HASHER, type Hasher } from '../../identidad/aplicacion/puertos';
import { MAX_FALLOS_PIN } from '../dominio/aprobacion';
import { verificarCodigo } from '../dominio/totp';
import { CIFRADOR, type CifradorSecretos, ESTADO_PIN, type EstadoPinAlmacen, type Supervisor } from './puertos';

export type FalloVerificacion =
  | { readonly tipo: 'bloqueado'; readonly error: DomainError }
  | { readonly tipo: 'credencial'; readonly error: DomainError; readonly bloqueadoAhora: boolean };

/**
 * Verifica la credencial de un supervisor (PIN dinámico TOTP o contraseña) con:
 *  · bloqueo tras MAX_FALLOS_PIN intentos;
 *  · anti-repetición: un código TOTP solo sirve una vez;
 *  · mensajes que no revelan cuál dato falló.
 */
@Injectable()
export class VerificadorSupervisor {
  constructor(
    @Inject(HASHER) private readonly hasher: Hasher,
    @Inject(CIFRADOR) private readonly cifrador: CifradorSecretos,
    @Inject(ESTADO_PIN) private readonly estado: EstadoPinAlmacen,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  async verificar(s: Supervisor, metodo: MetodoAutorizacion, credencial: string): AsyncResult<void, FalloVerificacion> {
    const bloqueo = await this.estado.segundosBloqueo(s.id);
    if (bloqueo !== null) {
      const minutos = Math.ceil(bloqueo / 60);
      return err({
        tipo: 'bloqueado',
        error: domainError('PIN_BLOQUEADO', `Autorizaciones de este supervisor bloqueadas por intentos fallidos. Intente en ${minutos} min`, {
          minutosRestantes: minutos,
        }),
      });
    }

    const valida = metodo === 'TOTP' ? await this.verificarTotp(s, credencial.trim()) : await this.hasher.verificar(s.passwordHash, credencial);
    if (valida === 'repetido') {
      return err({
        tipo: 'credencial',
        bloqueadoAhora: false,
        error: domainError('AUTORIZACION_RECHAZADA', 'Ese código ya fue utilizado. Espere el siguiente código de la aplicación'),
      });
    }
    if (valida === 'sin_inscripcion') {
      return err({
        tipo: 'credencial',
        bloqueadoAhora: false,
        error: domainError('AUTORIZACION_RECHAZADA', 'El supervisor no tiene PIN dinámico inscrito: use su contraseña'),
      });
    }
    if (!valida) {
      const r = await this.estado.registrarFallo(s.id);
      return err({
        tipo: 'credencial',
        bloqueadoAhora: r.bloqueado,
        error: r.bloqueado
          ? domainError('PIN_BLOQUEADO', 'Demasiados intentos fallidos: autorizaciones de este supervisor bloqueadas temporalmente')
          : domainError('AUTORIZACION_RECHAZADA', 'Supervisor o código incorrectos', { intentosRestantes: Math.max(0, MAX_FALLOS_PIN - r.fallos) }),
      });
    }
    await this.estado.limpiarFallos(s.id);
    return ok(undefined);
  }

  private async verificarTotp(s: Supervisor, codigo: string): Promise<boolean | 'repetido' | 'sin_inscripcion'> {
    if (!s.totpCifrado) return 'sin_inscripcion';
    const secreto = this.cifrador.descifrar(s.totpCifrado, s.id);
    const paso = verificarCodigo(secreto, codigo, this.reloj.ahora());
    secreto.fill(0);
    if (paso === null) return false;
    return (await this.estado.marcarPasoUsado(s.id, paso)) ? true : 'repetido';
  }
}