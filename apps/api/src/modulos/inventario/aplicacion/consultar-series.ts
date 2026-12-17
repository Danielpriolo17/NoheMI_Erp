import { Inject, Injectable } from '@nestjs/common';
import type { CertificadoSerie, ListaSeries } from '@nohemi/contracts';
import { type AsyncResult, type DomainError, domainError, err, ok } from '@nohemi/domain-core';
import { RELOJ, type Reloj } from '../../../comun/tiempo/reloj';
import { SERIES, type SeriesRepositorio } from './puertos';

const LIMITE = 100;

/** RF-09 · Búsqueda de números de serie y certificado de trazabilidad. */
@Injectable()
export class ConsultarSeries {
  constructor(
    @Inject(SERIES) private readonly repo: SeriesRepositorio,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  async listar(f: { q?: string | undefined; productoId?: string | undefined; estado?: string | undefined }): Promise<ListaSeries> {
    const filas = await this.repo.listar(f, LIMITE + 1);
    return { elementos: filas.slice(0, LIMITE), hayMas: filas.length > LIMITE };
  }

  async certificado(id: string): AsyncResult<CertificadoSerie, DomainError> {
    const c = await this.repo.certificado(id);
    if (!c) return err(domainError('NO_ENCONTRADO', 'La serie no existe'));
    return ok({ ...c, emitidoEn: this.reloj.ahora().toISOString() });
  }
}