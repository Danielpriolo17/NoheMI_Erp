import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { argon2id, hash, verify } from 'argon2';
import type { Hasher } from '../aplicacion/puertos';

/** Parámetros Argon2id (RNF-03, por encima del mínimo OWASP de 19 MiB / t=2). */
export const PARAMETROS_ARGON2 = { type: argon2id, memoryCost: 65536, timeCost: 3, parallelism: 1 } as const;

@Injectable()
export class Argon2Hasher implements Hasher {
  private hashFicticio: Promise<string> | null = null;

  async verificar(hashAlmacenado: string, plano: string): Promise<boolean> {
    try {
      return await verify(hashAlmacenado, plano);
    } catch {
      return false; // hash corrupto o con formato inválido
    }
  }

  async simularVerificacion(plano: string): Promise<void> {
    this.hashFicticio ??= hash(randomBytes(16).toString('hex'), PARAMETROS_ARGON2);
    await this.verificar(await this.hashFicticio, plano);
  }

  generar(plano: string): Promise<string> {
    return hash(plano, PARAMETROS_ARGON2);
  }
}