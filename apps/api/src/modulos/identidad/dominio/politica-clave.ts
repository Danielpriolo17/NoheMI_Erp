import { type DomainError, type Result, domainError, err, ok } from '@nohemi/domain-core';

/**
 * Regla de dominio adicional a la política del contrato (longitud y tipos de carácter):
 * la contraseña no puede contener el nombre de usuario.
 */
export function validarNuevaClave(nueva: string, username: string): Result<string, DomainError> {
  if (username.length >= 3 && nueva.toLowerCase().includes(username.toLowerCase())) {
    return err(domainError('VALIDACION', 'La contraseña no puede contener el nombre de usuario'));
  }
  return ok(nueva);
}