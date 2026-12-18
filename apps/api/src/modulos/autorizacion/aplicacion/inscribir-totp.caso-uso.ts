import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { EstadoTotp, InscripcionTotpPendiente } from '@nohemi/contracts';
import { type AsyncResult, type DomainError, domainError, err, ok } from '@nohemi/domain-core';
import { RELOJ, type Reloj } from '../../../comun/tiempo/reloj';
import { AUDITORIA, type RegistroAuditoria } from '../../auditoria/auditoria.puerto';
import { HASHER, type Hasher } from '../../identidad/aplicacion/puertos';
import type { SesionUsuario } from '../../identidad/dominio/sesion';
import { agruparSecreto, base32Codificar, base32Decodificar, uriInscripcion, verificarCodigo } from '../dominio/totp';
import {
  CIFRADOR, type CifradorSecretos, ESTADO_PIN, type EstadoPinAlmacen, GENERADOR_QR, type GeneradorQr, SUPERVISORES, type Supervisor,
  type SupervisorRepositorio,
} from './puertos';

/** Minutos para escanear el QR y confirmar con el primer código. */
export const MINUTOS_INSCRIPCION = 10;
export const EMISOR_TOTP = 'NoheMI';

/**
 * Inscripción del PIN dinámico del supervisor en dos pasos:
 *  1. iniciar: reingresa su contraseña → secreto nuevo (pendiente en Redis) + QR;
 *  2. confirmar: primer código correcto de la app → se guarda cifrado (AES-256-GCM).
 * Hasta confirmar, el secreto anterior (si existía) sigue vigente.
 */
@Injectable()
export class InscribirTotp {
  constructor(
    @Inject(SUPERVISORES) private readonly supervisores: SupervisorRepositorio,
    @Inject(ESTADO_PIN) private readonly estado: EstadoPinAlmacen,
    @Inject(CIFRADOR) private readonly cifrador: CifradorSecretos,
    @Inject(GENERADOR_QR) private readonly qr: GeneradorQr,
    @Inject(HASHER) private readonly hasher: Hasher,
    @Inject(AUDITORIA) private readonly auditoria: RegistroAuditoria,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  async consultar(sesion: SesionUsuario): Promise<EstadoTotp> {
    const s = await this.supervisores.buscarPorId(sesion.usuarioId);
    return { esSupervisor: s?.esSupervisor ?? false, inscrito: s?.totpCifrado != null };
  }

  async iniciar(sesion: SesionUsuario, clave: string, ip: string): AsyncResult<InscripcionTotpPendiente, DomainError> {
    const s = await this.supervisorHabilitado(sesion);
    if (!s.ok) return s;

    const bloqueo = await this.estado.segundosBloqueo(s.value.id);
    if (bloqueo !== null) {
      return err(domainError('PIN_BLOQUEADO', `Demasiados intentos fallidos. Intente en ${Math.ceil(bloqueo / 60)} min`, {
        minutosRestantes: Math.ceil(bloqueo / 60),
      }));
    }
    if (!(await this.hasher.verificar(s.value.passwordHash, clave))) {
      const r = await this.estado.registrarFallo(s.value.id);
      await this.auditar(sesion, ip, 'TOTP_INSCRIPCION_FALLIDA', { motivo: 'clave_incorrecta' });
      return err(
        r.bloqueado
          ? domainError('PIN_BLOQUEADO', 'Demasiados intentos fallidos: inscripción bloqueada temporalmente')
          : domainError('CREDENCIALES_INVALIDAS', 'La contraseña no es correcta'),
      );
    }
    await this.estado.limpiarFallos(s.value.id);

    const secreto = base32Codificar(randomBytes(20)); // 160 bits, recomendado por RFC 4226
    await this.estado.guardarInscripcion(s.value.id, secreto, MINUTOS_INSCRIPCION * 60);
    const uri = uriInscripcion(secreto, s.value.username, EMISOR_TOTP);
    return ok({
      secreto: agruparSecreto(secreto),
      uri,
      qr: await this.qr.generar(uri),
      expiraEn: new Date(this.reloj.ahora().getTime() + MINUTOS_INSCRIPCION * 60_000).toISOString(),
    });
  }

  async confirmar(sesion: SesionUsuario, codigo: string, ip: string): AsyncResult<void, DomainError> {
    const s = await this.supervisorHabilitado(sesion);
    if (!s.ok) return s;
    const pendiente = await this.estado.obtenerInscripcion(s.value.id);
    if (!pendiente) return err(domainError('VALIDACION', 'La inscripción venció o no se ha iniciado. Comience de nuevo'));

    const secreto = base32Decodificar(pendiente);
    const paso = verificarCodigo(secreto, codigo, this.reloj.ahora());
    if (paso === null) {
      const r = await this.estado.registrarFallo(s.value.id);
      await this.auditar(sesion, ip, 'TOTP_INSCRIPCION_FALLIDA', { motivo: 'codigo_incorrecto' });
      if (r.bloqueado) {
        await this.estado.eliminarInscripcion(s.value.id);
        return err(domainError('PIN_BLOQUEADO', 'Demasiados intentos fallidos: inscripción cancelada y bloqueada temporalmente'));
      }
      return err(domainError('VALIDACION', 'Código incorrecto. Verifique que la hora del teléfono sea automática'));
    }

    await this.supervisores.guardarSecretoTotp(s.value.id, this.cifrador.cifrar(secreto, s.value.id));
    secreto.fill(0);
    await this.estado.marcarPasoUsado(s.value.id, paso);
    await this.estado.eliminarInscripcion(s.value.id);
    await this.estado.limpiarFallos(s.value.id);
    await this.auditar(sesion, ip, 'TOTP_INSCRITO', { reemplazo: s.value.totpCifrado !== null });
    return ok(undefined);
  }

  private async supervisorHabilitado(sesion: SesionUsuario): AsyncResult<Supervisor, DomainError> {
    const s = await this.supervisores.buscarPorId(sesion.usuarioId);
    if (!s?.activo) return err(domainError('NO_AUTENTICADO', 'Usuario inexistente o inactivo'));
    if (!s.esSupervisor) return err(domainError('PROHIBIDO', 'Solo los supervisores pueden inscribir un PIN dinámico'));
    return ok(s);
  }

  private auditar(sesion: SesionUsuario, ip: string, accion: string, valorNuevo: Record<string, unknown>): Promise<void> {
    return this.auditoria.registrar({
      modulo: 'SEGURIDAD',
      accion,
      entidad: 'usuario',
      entidadId: sesion.usuarioId,
      usuarioId: sesion.usuarioId,
      terminalId: sesion.terminal?.id ?? null,
      ip,
      valorNuevo,
    });
  }
}