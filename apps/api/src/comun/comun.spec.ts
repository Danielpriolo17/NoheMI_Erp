import { HttpException } from '@nestjs/common';
import { domainError, err, ok } from '@nohemi/domain-core';
import { cargarEntorno } from '../config/entorno';
import { traducirErrorBaseDatos } from './errores/errores-base-datos';
import { ExcepcionDominio, ExcepcionValidacion, desenvolver } from './errores/excepcion-dominio';
import { FiltroErrores } from './errores/filtro-errores';
import { enmascarar } from './http/enmascarar';
import { ValidacionZod } from './http/validacion-zod.pipe';
import { LoginSolicitud } from '@nohemi/contracts';

const errorPg = (originalCode: string, originalMessage: string) => ({
  code: 'P2010',
  meta: { driverAdapterError: { cause: { originalCode, originalMessage } } },
});

describe('Traducción de errores de PostgreSQL', () => {
  it('mapea SQLSTATE NH y CHECKs a códigos de dominio sin filtrar filas', () => {
    expect(traducirErrorBaseDatos(errorPg('NH060', 'Orden de salida OS-1 ya validada en portería'))).toEqual({
      codigo: 'QR_UTILIZADO',
      mensaje: 'Orden de salida OS-1 ya validada en portería',
    });
    expect(
      traducirErrorBaseDatos(errorPg('23514', 'new row for relation "inventario_saldo" violates check constraint "inventario_saldo_no_negativo_chk"')),
    ).toEqual({ codigo: 'STOCK_INSUFICIENTE', mensaje: 'La operación viola una regla de integridad del negocio', detalle: { restriccion: 'inventario_saldo_no_negativo_chk' } });
    expect(traducirErrorBaseDatos(errorPg('23505', 'duplicate key value violates unique constraint "x_key"'))?.codigo).toBe('VALIDACION');
    expect(traducirErrorBaseDatos(errorPg('23514', 'violates check constraint "otro_chk"'))?.detalle).toEqual({ restriccion: 'otro_chk' });
    expect(traducirErrorBaseDatos(errorPg('42501', 'permission denied for table evento'))?.codigo).toBe('PROHIBIDO');
    expect(traducirErrorBaseDatos(errorPg('08006', 'connection failure'))).toBeNull();
    expect(traducirErrorBaseDatos(new Error('x'))).toBeNull();
    expect(traducirErrorBaseDatos(null)).toBeNull();
  });
});

describe('FiltroErrores', () => {
  const f = new FiltroErrores();
  it('construye respuestas uniformes por tipo de excepción', () => {
    expect(f.construir(new ExcepcionDominio(domainError('CUENTA_BLOQUEADA', 'x', { minutosRestantes: 3 })), 's1')).toEqual({
      estado: 423,
      cuerpo: { codigo: 'CUENTA_BLOQUEADA', mensaje: 'x', detalle: { minutosRestantes: 3 }, solicitudId: 's1' },
    });
    expect(f.construir(new ExcepcionValidacion([{ ruta: 'a', mensaje: 'b' }]), 's2').estado).toBe(400);
    expect(f.construir(errorPg('NH030', 'Periodo cerrado'), 's3')).toEqual({ estado: 409, cuerpo: { codigo: 'PERIODO_CERRADO', mensaje: 'Periodo cerrado', solicitudId: 's3' } });
    expect(f.construir(new HttpException('No existe', 404), 's4').cuerpo.codigo).toBe('HTTP_404');
    expect(f.construir(new Error('secreto interno'), 's5')).toEqual({
      estado: 500,
      cuerpo: { codigo: 'ERROR_INTERNO', mensaje: 'Error interno del servidor', solicitudId: 's5' },
    });
  });
  it('desenvolver lanza solo en Err', () => {
    expect(desenvolver(ok(1))).toBe(1);
    expect(() => desenvolver(err(domainError('PROHIBIDO', 'no')))).toThrow(ExcepcionDominio);
  });
});

describe('Validación y enmascaramiento', () => {
  it('ValidacionZod normaliza y reporta campos', () => {
    const pipe = new ValidacionZod(LoginSolicitud);
    expect(pipe.transform({ username: '  Caja.01 ', password: 'x' })).toEqual({ username: 'caja.01', password: 'x' });
    expect(() => pipe.transform({})).toThrow(ExcepcionValidacion);
  });
  it('enmascarar elimina campos en cualquier profundidad', () => {
    const datos = { sku: 'A', cpp: 1, lineas: [{ cpp: 2, margen: 3, cant: 4, fecha: new Date(0) }], meta: null };
    expect(enmascarar(datos, new Set(['cpp', 'margen']))).toEqual({ sku: 'A', lineas: [{ cant: 4, fecha: new Date(0) }], meta: null });
    expect(enmascarar(datos, new Set())).toBe(datos);
    expect(enmascarar('texto', new Set(['x']))).toBe('texto');
  });
});

describe('Entorno', () => {
  const base = {
    DATABASE_URL: 'postgresql://a@b/c',
    REDIS_URL: 'redis://x',
    ORIGENES_PERMITIDOS: 'http://localhost:3000, https://pos.ferre.co',
    CLAVE_CIFRADO_SECRETOS: Buffer.alloc(32, 7).toString('base64'),
  };
  it('valida y normaliza', () => {
    const e = cargarEntorno(base);
    expect(e.ORIGENES_PERMITIDOS).toEqual(['http://localhost:3000', 'https://pos.ferre.co']);
    expect(e.COOKIE_SEGURA).toBe(false);
    expect(e.CLAVE_CIFRADO_SECRETOS.equals(Buffer.alloc(32, 7))).toBe(true);
  });
  it('falla sin variables obligatorias, con clave de cifrado inválida y sin cookies seguras en producción', () => {
    expect(() => cargarEntorno({})).toThrow('Configuración inválida');
    expect(() => cargarEntorno({ ...base, CLAVE_CIFRADO_SECRETOS: 'corta' })).toThrow('32 bytes');
    expect(() => cargarEntorno({ ...base, NODE_ENV: 'production' })).toThrow('COOKIE_SEGURA');
  });
});