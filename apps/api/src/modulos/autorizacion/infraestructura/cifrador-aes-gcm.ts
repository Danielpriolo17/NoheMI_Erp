import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { ENTORNO, type Entorno } from '../../../config/entorno';
import type { CifradorSecretos } from '../aplicacion/puertos';

const VERSION = 1;
const LARGO_IV = 12;
const LARGO_TAG = 16;

/**
 * AES-256-GCM con clave derivada (HKDF-SHA256) de CLAVE_CIFRADO_SECRETOS.
 * Formato: [versión 1 B][IV 12 B][tag 16 B][texto cifrado]. El `contexto` (id del usuario)
 * va como dato autenticado: un secreto copiado a otra fila no se puede descifrar.
 */
@Injectable()
export class CifradorAesGcm implements CifradorSecretos {
  private readonly clave: Buffer;

  constructor(@Inject(ENTORNO) entorno: Entorno) {
    this.clave = Buffer.from(hkdfSync('sha256', entorno.CLAVE_CIFRADO_SECRETOS, Buffer.alloc(0), 'nohemi:totp:v1', 32));
  }

  cifrar(plano: Buffer, contexto: string): Buffer {
    const iv = randomBytes(LARGO_IV);
    const c = createCipheriv('aes-256-gcm', this.clave, iv);
    c.setAAD(Buffer.from(contexto));
    const cifrado = Buffer.concat([c.update(plano), c.final()]);
    return Buffer.concat([Buffer.from([VERSION]), iv, c.getAuthTag(), cifrado]);
  }

  descifrar(datos: Buffer, contexto: string): Buffer {
    if (datos.length <= 1 + LARGO_IV + LARGO_TAG || datos[0] !== VERSION) throw new Error('Secreto cifrado con formato desconocido');
    const iv = datos.subarray(1, 1 + LARGO_IV);
    const tag = datos.subarray(1 + LARGO_IV, 1 + LARGO_IV + LARGO_TAG);
    const d = createDecipheriv('aes-256-gcm', this.clave, iv);
    d.setAAD(Buffer.from(contexto));
    d.setAuthTag(tag);
    return Buffer.concat([d.update(datos.subarray(1 + LARGO_IV + LARGO_TAG)), d.final()]);
  }
}