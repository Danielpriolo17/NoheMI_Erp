import { Injectable } from '@nestjs/common';
import { TIPOS_DOCUMENTO, type TipoDocumento } from '@nohemi/contracts';
import { type AsyncResult, type DomainError, domainError, err, ok } from '@nohemi/domain-core';
import { decidirReserva, elegirConsecutivo } from '../dominio/numeracion';
import { CalendarioFiscal } from './calendario-fiscal';
import type { FiscalEscritura } from './puertos';

export interface CriterioNumero {
  readonly tipoDocumento: TipoDocumento;
  readonly terminalId: string | null;
  readonly sucursalId: string | null;
}

export interface NumeroAsignado {
  readonly consecutivoId: string;
  readonly prefijo: string;
  readonly numero: number;
  /** Número completo impreso en el documento, p. ej. "FE10234". */
  readonly documento: string;
  /** Este número llevó el rango al 85 %: el llamador puede notificar. */
  readonly cruzaUmbral: boolean;
}

/**
 * RF-03 · Asigna el siguiente número SIN SALTOS. Debe llamarse con el `repo` de la MISMA
 * transacción que inserta el documento: si el documento no se guarda, el número tampoco
 * se consume (rollback). La BD rechaza además cualquier avance que no sea de a uno (NH080).
 */
@Injectable()
export class EmisorNumeracion {
  constructor(private readonly calendario: CalendarioFiscal) {}

  async siguiente(repo: FiscalEscritura, c: CriterioNumero): AsyncResult<NumeroAsignado, DomainError> {
    const id = elegirConsecutivo(await repo.candidatos(c.tipoDocumento), c.terminalId, c.sucursalId);
    if (!id) {
      return err(domainError('SIN_NUMERACION', `No hay un consecutivo activo de ${TIPOS_DOCUMENTO[c.tipoDocumento].titulo} para esta caja o sucursal`));
    }
    const fila = await repo.bloquearConsecutivo(id);
    if (!fila) return err(domainError('SIN_NUMERACION', 'El consecutivo dejó de existir'));
    const r = decidirReserva(fila, this.calendario.hoy());
    if (!r.ok) return r;
    await repo.avanzar(id, r.value.cruzaUmbral);
    return ok({ consecutivoId: id, prefijo: fila.prefijo, numero: r.value.numero, documento: `${fila.prefijo}${r.value.numero}`, cruzaUmbral: r.value.cruzaUmbral });
  }
}