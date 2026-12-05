import { TIPOS_DOCUMENTO, type Perifericos, type TipoDocumento, type TipoTerminal } from '@nohemi/contracts';
import { type DomainError, type Result, domainError, err, ok } from '@nohemi/domain-core';
import { type Candidato, elegirConsecutivo } from '../../fiscal/dominio/numeracion';

/** RF-04 · Reglas de configuración de estaciones POS, vendedores, colectores y portería. */

export interface ContextoTerminal {
  readonly sucursal: { readonly activa: boolean } | null;
  readonly bodega: { readonly sucursalId: string; readonly activa: boolean; readonly permiteFacturacion: boolean } | null;
}

export function validarTerminal(
  d: { readonly tipo: TipoTerminal; readonly sucursalId: string; readonly bodegaDescargaId: string | null },
  ctx: ContextoTerminal,
): Result<void, DomainError> {
  if (!ctx.sucursal) return err(domainError('NO_ENCONTRADO', 'La sucursal no existe'));
  if (!ctx.sucursal.activa) return err(domainError('VALIDACION', 'La sucursal está inactiva'));
  if (d.bodegaDescargaId) {
    if (!ctx.bodega) return err(domainError('NO_ENCONTRADO', 'La bodega de descarga no existe'));
    if (ctx.bodega.sucursalId !== d.sucursalId) return err(domainError('VALIDACION', 'La bodega de descarga debe pertenecer a la sucursal de la terminal'));
    if (!ctx.bodega.activa) return err(domainError('VALIDACION', 'La bodega de descarga está inactiva'));
    if (d.tipo === 'POS' && !ctx.bodega.permiteFacturacion) {
      return err(domainError('VALIDACION', 'La bodega de descarga de una caja POS debe permitir facturación'));
    }
  }
  return ok(undefined);
}

/** Cambiar de sucursal dejaría su numeración asignada en la sucursal anterior. */
export function validarCambioSucursal(actual: { readonly sucursalId: string; readonly consecutivosPropios: number }, nuevaSucursalId: string): Result<void, DomainError> {
  if (actual.sucursalId !== nuevaSucursalId && actual.consecutivosPropios > 0) {
    return err(domainError('VALIDACION', 'La terminal tiene consecutivos asignados: inactívelos antes de cambiarla de sucursal'));
  }
  return ok(undefined);
}

export interface ConsecutivoActivo extends Candidato {
  readonly tipoDocumento: TipoDocumento;
  readonly prefijo: string;
}

/** Numeración que usará la terminal para cada documento (terminal > sucursal > global). */
export function consecutivosDeTerminal(t: { readonly id: string; readonly sucursalId: string }, activos: readonly ConsecutivoActivo[]): ConsecutivoActivo[] {
  const tipos = [...new Set(activos.map((c) => c.tipoDocumento))];
  return tipos.flatMap((tipo) => {
    const delTipo = activos.filter((c) => c.tipoDocumento === tipo);
    const id = elegirConsecutivo(delTipo, t.id, t.sucursalId);
    const elegido = delTipo.find((c) => c.id === id);
    return elegido ? [elegido] : [];
  });
}

/** Configuración incompleta para operar: se muestra, no bloquea el guardado. */
export function advertenciasTerminal(
  t: { readonly tipo: TipoTerminal; readonly bodegaDescargaId: string | null; readonly perifericos: Perifericos; readonly activa: boolean },
  numeracion: readonly { readonly tipoDocumento: TipoDocumento }[],
): string[] {
  if (!t.activa || t.tipo !== 'POS') return [];
  const a: string[] = [];
  const tipos = new Set(numeracion.map((c) => c.tipoDocumento));
  if (!tipos.has('TIRILLA_POS') && !tipos.has('FACTURA_ELECTRONICA')) {
    a.push(`Sin consecutivo de venta (${TIPOS_DOCUMENTO.TIRILLA_POS.titulo} o ${TIPOS_DOCUMENTO.FACTURA_ELECTRONICA.titulo.toLowerCase()})`);
  }
  if (!tipos.has('FACTURA_CONTINGENCIA')) a.push('Sin consecutivo de contingencia: no podrá facturar sin internet');
  if (!t.bodegaDescargaId) a.push('Sin bodega de descarga: las ventas no podrán descontar inventario');
  if (!t.perifericos.impresoraTirillas) a.push('Sin impresora de tirillas');
  return a;
}