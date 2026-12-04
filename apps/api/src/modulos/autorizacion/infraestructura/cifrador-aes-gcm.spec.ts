import type { Entorno } from '../../../config/entorno';
import { CifradorAesGcm } from './cifrador-aes-gcm';

describe('Cifrador AES-256-GCM de secretos', () => {
  const cifrador = new CifradorAesGcm({ CLAVE_CIFRADO_SECRETOS: Buffer.alloc(32, 9) } as Entorno);
  const secreto = Buffer.from('12345678901234567890');

  it('cifra con IV aleatorio y descifra con el mismo contexto', () => {
    const a = cifrador.cifrar(secreto, 'usuario-1');
    const b = cifrador.cifrar(secreto, 'usuario-1');
    expect(a.equals(b)).toBe(false);
    expect(cifrador.descifrar(a, 'usuario-1').equals(secreto)).toBe(true);
  });

  it('rechaza otro contexto, datos alterados, otra clave y formatos desconocidos', () => {
    const c = cifrador.cifrar(secreto, 'usuario-1');
    expect(() => cifrador.descifrar(c, 'usuario-2')).toThrow();
    const alterado = Buffer.from(c);
    alterado[alterado.length - 1] = (alterado[alterado.length - 1] as number) ^ 1;
    expect(() => cifrador.descifrar(alterado, 'usuario-1')).toThrow();
    const otro = new CifradorAesGcm({ CLAVE_CIFRADO_SECRETOS: Buffer.alloc(32, 8) } as Entorno);
    expect(() => otro.descifrar(c, 'usuario-1')).toThrow();
    expect(() => cifrador.descifrar(Buffer.from([2, ...c.subarray(1)]), 'usuario-1')).toThrow('formato desconocido');
    expect(() => cifrador.descifrar(Buffer.alloc(10), 'usuario-1')).toThrow('formato desconocido');
  });
});