/**
 * CB-05 / RF-06 · Merma técnica de corte y apertura de empaques. La merma se registra
 * directo en el Kardex mientras el acumulado del mes no supere el tope de la categoría
 * (regla de @nohemi/domain-core, reforzada por el trigger nh_kardex_merma).
 */
import { type DomainError, type Result, dec, domainError, err, evaluarMermaCorte, ok } from '@nohemi/domain-core';

export type OrigenMerma = 'CORTE' | 'APERTURA_EMPAQUE';

export interface SolicitudMerma {
  readonly origen: OrigenMerma;
  /** Merma en unidad base (en una apertura puede ser 0: solo se deja constancia). */
  readonly cantidad: string;
  readonly empaquesAbiertos: number | null;
}

export interface ContextoMerma {
  readonly sku: string;
  readonly esKit: boolean;
  readonly controlaSerie: boolean;
  readonly estado: string;
  readonly decimales: number;
  readonly unidadBase: string;
  readonly categoria: string;
  readonly topePct: string;
  /** Empaque abierto (apertura): código y factor a la unidad base. */
  readonly empaque: { readonly codigo: string; readonly factor: string } | null;
  readonly acumulado: { readonly salidasMes: string; readonly mermaMes: string; readonly umbralSuperado: boolean };
}

export interface MermaValidada {
  /** null = apertura sin merma: no hay movimiento de Kardex. */
  readonly cantidad: string | null;
  readonly porcentajeResultante: string | null;
  readonly justificacion: string;
}

const fmt = (v: string) => v.replace('.', ',');

export function validarMerma(d: SolicitudMerma, ctx: ContextoMerma, observacion: string | null): Result<MermaValidada, DomainError> {
  if (ctx.esKit) return err(domainError('VALIDACION', `${ctx.sku} es un kit: registre la merma de sus componentes`));
  if (ctx.controlaSerie) return err(domainError('VALIDACION', `${ctx.sku} controla serie: no se fracciona; use un ajuste por rotura`));
  if (ctx.estado === 'INACTIVO') return err(domainError('VALIDACION', `${ctx.sku} está inactivo`));
  const q = dec(d.cantidad);
  if (q.isNegative()) return err(domainError('VALIDACION', 'La merma no puede ser negativa'));
  if (q.decimalPlaces() > ctx.decimales) {
    return err(domainError('DECIMALES_NO_PERMITIDOS', `${ctx.sku} admite ${ctx.decimales === 0 ? 'solo cantidades enteras' : `hasta ${ctx.decimales} decimales`}`));
  }

  let detalle: string;
  if (d.origen === 'APERTURA_EMPAQUE') {
    if (!ctx.empaque || !dec(ctx.empaque.factor).gt(1) || !dec(ctx.empaque.factor).isInteger()) {
      return err(domainError('VALIDACION', 'Elija el empaque cerrado que se abrió (caja, paquete, bulto…)'));
    }
    const empaques = d.empaquesAbiertos ?? 0;
    if (!Number.isInteger(empaques) || empaques < 1) return err(domainError('VALIDACION', 'Indique cuántos empaques se abrieron'));
    const contenido = dec(ctx.empaque.factor).times(empaques);
    if (q.gt(contenido)) return err(domainError('VALIDACION', `La merma supera el contenido de lo abierto (${fmt(contenido.toString())} ${ctx.unidadBase})`));
    detalle = `Apertura de ${empaques} ${ctx.empaque.codigo} × ${fmt(ctx.empaque.factor)} ${ctx.unidadBase}${q.gt(0) ? `: ${fmt(q.toString())} ${ctx.unidadBase} de merma` : ' sin merma'}`;
  } else {
    if (q.lte(0)) return err(domainError('VALIDACION', 'Indique la merma de corte'));
    detalle = `Merma técnica de corte: ${fmt(q.toString())} ${ctx.unidadBase}`;
  }
  const justificacion = observacion ? `${detalle}. ${observacion}` : detalle;
  if (q.isZero()) return ok({ cantidad: null, porcentajeResultante: null, justificacion });

  if (dec(ctx.topePct).lte(0)) {
    return err(domainError('VALIDACION', `La categoría ${ctx.categoria} no admite merma de corte (tope 0 %): registre un ajuste por merma con aprobación`));
  }
  const r = evaluarMermaCorte(ctx.acumulado, q, ctx.topePct);
  if (!r.ok) return r;
  return ok({ cantidad: q.toString(), porcentajeResultante: r.value.porcentajeResultante, justificacion });
}

/** Periodo AAAAMM de una fecha contable AAAA-MM-DD. */
export const periodoDe = (fechaContable: string): number => Number(fechaContable.slice(0, 7).replace('-', ''));