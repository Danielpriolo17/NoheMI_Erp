import { evaluarFacultad, hashContexto, jsonCanonico } from './aprobacion';
import {
  agruparSecreto, base32Codificar, base32Decodificar, generarCodigo, pasoDe, uriInscripcion, verificarCodigo,
} from './totp';

// Vectores del RFC 6238 (apéndice B, SHA-1, secreto ASCII "12345678901234567890")
const SECRETO_RFC = Buffer.from('12345678901234567890');
const VECTORES: [number, string][] = [
  [59, '94287082'],
  [1111111109, '07081804'],
  [1111111111, '14050471'],
  [1234567890, '89005924'],
  [2000000000, '69279037'],
  [20000000000, '65353130'],
];

describe('TOTP (RFC 6238)', () => {
  it.each(VECTORES)('t=%i produce %s', (segundos, esperado) => {
    expect(generarCodigo(SECRETO_RFC, pasoDe(new Date(segundos * 1000)), 8)).toBe(esperado);
  });

  it('Base32 ida y vuelta, ignorando espacios y minúsculas', () => {
    expect(base32Codificar(Buffer.from('Hola!'))).toBe('JBXWYYJB');
    expect(base32Codificar(SECRETO_RFC)).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(base32Decodificar('gezd gnbv gy3t qojq gezd gnbv gy3t qojq').equals(SECRETO_RFC)).toBe(true);
    expect(() => base32Decodificar('ABC1')).toThrow('Base32');
    expect(agruparSecreto('JBSWY3DPEHPK3PXP')).toBe('JBSW Y3DP EHPK 3PXP');
  });

  it('acepta ±1 paso de desfase y devuelve el paso exacto', () => {
    const ahora = new Date(1_700_000_000_000);
    const paso = pasoDe(ahora);
    expect(verificarCodigo(SECRETO_RFC, generarCodigo(SECRETO_RFC, paso), ahora)).toBe(paso);
    expect(verificarCodigo(SECRETO_RFC, generarCodigo(SECRETO_RFC, paso - 1), ahora)).toBe(paso - 1);
    expect(verificarCodigo(SECRETO_RFC, generarCodigo(SECRETO_RFC, paso + 1), ahora)).toBe(paso + 1);
    expect(verificarCodigo(SECRETO_RFC, generarCodigo(SECRETO_RFC, paso - 2), ahora)).toBeNull();
    expect(verificarCodigo(SECRETO_RFC, '12345', ahora)).toBeNull();
    expect(verificarCodigo(SECRETO_RFC, 'abcdef', ahora)).toBeNull();
  });

  it('URI de inscripción con emisor y parámetros estándar', () => {
    const uri = uriInscripcion('JBSWY3DPEHPK3PXP', 'jefe.caja', 'NoheMI');
    expect(uri).toBe('otpauth://totp/NoheMI%3Ajefe.caja?secret=JBSWY3DPEHPK3PXP&issuer=NoheMI&algorithm=SHA1&digits=6&period=30');
  });
});

describe('Facultad del aprobador', () => {
  const admin = { id: 'a', esSupervisor: true, permisos: ['aprobacion:otorgar', 'facturacion:anular', 'caja:aprobar'] };

  it('autoriza con supervisor, permiso base y facultad de la acción', () => {
    expect(evaluarFacultad(admin, 'cajero', 'factura:anular').ok).toBe(true);
  });

  it('aplica segregación de funciones', () => {
    const r = evaluarFacultad(admin, 'a', 'factura:anular');
    expect(!r.ok && r.error.codigo).toBe('SOD');
  });

  it('rechaza sin facultad específica, sin permiso base o sin marca de supervisor', () => {
    const sinFacultad = evaluarFacultad(admin, 'cajero', 'cliente:liberar_cupo');
    expect(!sinFacultad.ok && sinFacultad.error).toMatchObject({ codigo: 'AUTORIZACION_RECHAZADA', detalle: { accion: 'cliente:liberar_cupo' } });
    expect(evaluarFacultad({ ...admin, permisos: ['facturacion:anular'] }, 'cajero', 'factura:anular').ok).toBe(false);
    expect(evaluarFacultad({ ...admin, esSupervisor: false }, 'cajero', 'factura:anular').ok).toBe(false);
  });
});

describe('Contexto aprobado', () => {
  it('JSON canónico independiente del orden de claves', () => {
    expect(jsonCanonico({ b: 1, a: { d: [1, { z: true, y: null }], c: 'x' }, u: undefined })).toBe(
      '{"a":{"c":"x","d":[1,{"y":null,"z":true}]},"b":1}',
    );
    expect(hashContexto({ x: 1, y: 2 })).toBe(hashContexto({ y: 2, x: 1 }));
    expect(hashContexto({ x: 1 })).not.toBe(hashContexto({ x: 2 }));
    expect(hashContexto({})).toHaveLength(64);
  });
});