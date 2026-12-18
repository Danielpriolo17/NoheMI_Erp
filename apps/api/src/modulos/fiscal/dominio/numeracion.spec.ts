import {
  alertasDeConsecutivo, alertasDeResolucion, decidirReserva, diasEntre, elegirConsecutivo, fechaLocal, ordenarAlertas, seSolapan, usoDeRango,
  validarNuevaResolucion, validarNuevoConsecutivo,
} from './numeracion';

const HOY = '2026-12-04';

describe('Uso de rango y fechas', () => {
  it('calcula usados, disponibles y porcentaje truncado', () => {
    expect(usoDeRango({ desde: 1, hasta: 1000, siguiente: 1 })).toEqual({ usados: 0, total: 1000, disponibles: 1000, porcentaje: 0 });
    expect(usoDeRango({ desde: 1, hasta: 1000, siguiente: 851 })).toEqual({ usados: 850, total: 1000, disponibles: 150, porcentaje: 85 });
    expect(usoDeRango({ desde: 101, hasta: 103, siguiente: 104 }).disponibles).toBe(0);
    expect(usoDeRango({ desde: 1, hasta: 3, siguiente: 2 }).porcentaje).toBe(33.3);
  });

  it('detecta solapes de rangos (extremos incluidos)', () => {
    expect(seSolapan({ desde: 1, hasta: 100 }, { desde: 100, hasta: 200 })).toBe(true);
    expect(seSolapan({ desde: 1, hasta: 100 }, { desde: 101, hasta: 200 })).toBe(false);
    expect(seSolapan({ desde: 50, hasta: 60 }, { desde: 1, hasta: 1000 })).toBe(true);
  });

  it('usa la fecha local del negocio y cuenta días calendario', () => {
    // 2026-12-05 03:00 UTC sigue siendo 4 de diciembre en Bogotá (UTC-5)
    expect(fechaLocal(new Date('2026-12-05T03:00:00Z'), 'America/Bogota')).toBe('2026-12-04');
    expect(diasEntre('2026-12-04', '2026-12-19')).toBe(15);
    expect(diasEntre('2026-12-04', '2026-12-03')).toBe(-1);
    expect(diasEntre('2026-12-31', '2027-01-01')).toBe(1);
  });
});

describe('Alta de resoluciones', () => {
  const nueva = { prefijo: 'FE', desde: 1001, hasta: 5000, vigenteHasta: '2028-12-01' };

  it('acepta un rango libre y rechaza solapes o resoluciones vencidas', () => {
    expect(validarNuevaResolucion(nueva, HOY, [{ desde: 1, hasta: 1000, numeroResolucion: '187600001' }]).ok).toBe(true);
    const solape = validarNuevaResolucion(nueva, HOY, [{ desde: 4000, hasta: 9000, numeroResolucion: '187600002' }]);
    expect(!solape.ok && solape.error).toMatchObject({ codigo: 'RANGO_SOLAPADO', mensaje: expect.stringContaining('187600002') });
    const vencida = validarNuevaResolucion({ ...nueva, vigenteHasta: '2026-12-03' }, HOY, []);
    expect(!vencida.ok && vencida.error.codigo).toBe('RESOLUCION_NO_VIGENTE');
  });
});

describe('Alta de consecutivos', () => {
  const resolucion = { tipoDocumento: 'TIRILLA_POS' as const, prefijo: 'POS', desde: 1, hasta: 10000, vigenteHasta: '2027-06-30', estado: 'ACTIVO' as const };
  const nuevo = { tipoDocumento: 'TIRILLA_POS' as const, prefijo: 'POS', desde: 1, hasta: 5000 };
  const ctx = { resolucion, mismoPrefijo: [], activosMismoAlcance: 0 };
  const codigo = (r: ReturnType<typeof validarNuevoConsecutivo>) => (r.ok ? 'OK' : r.error.codigo);

  it('valida resolución, tipo, vigencia y rango contenido', () => {
    expect(codigo(validarNuevoConsecutivo(nuevo, ctx, HOY))).toBe('OK');
    expect(codigo(validarNuevoConsecutivo(nuevo, { ...ctx, resolucion: null }, HOY))).toBe('NO_ENCONTRADO');
    expect(codigo(validarNuevoConsecutivo(nuevo, { ...ctx, resolucion: { ...resolucion, estado: 'INACTIVO' } }, HOY))).toBe('RESOLUCION_NO_VIGENTE');
    expect(codigo(validarNuevoConsecutivo(nuevo, { ...ctx, resolucion: { ...resolucion, tipoDocumento: 'FACTURA_ELECTRONICA' } }, HOY))).toBe('VALIDACION');
    expect(codigo(validarNuevoConsecutivo(nuevo, { ...ctx, resolucion: { ...resolucion, vigenteHasta: '2026-12-01' } }, HOY))).toBe('RESOLUCION_NO_VIGENTE');
    expect(codigo(validarNuevoConsecutivo({ ...nuevo, hasta: 10001 }, ctx, HOY))).toBe('VALIDACION');
  });

  it('impide reutilizar números y duplicar el alcance activo', () => {
    expect(codigo(validarNuevoConsecutivo(nuevo, { ...ctx, mismoPrefijo: [{ desde: 4001, hasta: 6000 }] }, HOY))).toBe('RANGO_SOLAPADO');
    expect(codigo(validarNuevoConsecutivo(nuevo, { ...ctx, activosMismoAlcance: 1 }, HOY))).toBe('DUPLICADO');
  });

  it('los documentos internos no necesitan resolución', () => {
    const remision = { tipoDocumento: 'REMISION' as const, prefijo: 'REM', desde: 1, hasta: 999999 };
    expect(codigo(validarNuevoConsecutivo(remision, { resolucion: null, mismoPrefijo: [], activosMismoAlcance: 0 }, HOY))).toBe('OK');
  });
});

describe('Emisión de números', () => {
  const base = {
    desde: 1,
    hasta: 100,
    siguiente: 84,
    estado: 'ACTIVO' as const,
    alerta85Emitida: false,
    resolucion: { vigenteDesde: '2026-01-01', vigenteHasta: '2027-01-01', estado: 'ACTIVO' as const },
  };

  it('emite el siguiente número y marca el cruce del 85 % una sola vez', () => {
    expect(decidirReserva(base, HOY)).toEqual({ ok: true, value: { numero: 84, cruzaUmbral: false } });
    expect(decidirReserva({ ...base, siguiente: 85 }, HOY)).toEqual({ ok: true, value: { numero: 85, cruzaUmbral: true } });
    expect(decidirReserva({ ...base, siguiente: 90, alerta85Emitida: true }, HOY)).toEqual({ ok: true, value: { numero: 90, cruzaUmbral: false } });
    expect(decidirReserva({ ...base, siguiente: 100 }, HOY).ok).toBe(true);
  });

  it('bloquea rango agotado, consecutivo inactivo y resolución fuera de vigencia', () => {
    const codigo = (r: ReturnType<typeof decidirReserva>) => (r.ok ? 'OK' : r.error.codigo);
    expect(codigo(decidirReserva({ ...base, siguiente: 101 }, HOY))).toBe('NUMERACION_AGOTADA');
    expect(codigo(decidirReserva({ ...base, estado: 'INACTIVO' }, HOY))).toBe('SIN_NUMERACION');
    expect(codigo(decidirReserva({ ...base, resolucion: { ...base.resolucion, vigenteHasta: '2026-12-03' } }, HOY))).toBe('RESOLUCION_NO_VIGENTE');
    expect(codigo(decidirReserva({ ...base, resolucion: { ...base.resolucion, vigenteDesde: '2026-12-05' } }, HOY))).toBe('RESOLUCION_NO_VIGENTE');
    expect(codigo(decidirReserva({ ...base, resolucion: { ...base.resolucion, estado: 'INACTIVO' } }, HOY))).toBe('RESOLUCION_NO_VIGENTE');
    expect(codigo(decidirReserva({ ...base, resolucion: null }, HOY))).toBe('OK');
  });

  it('elige el consecutivo de la terminal, luego el de la sucursal, luego el global', () => {
    const c = [
      { id: 'g', alcance: 'GLOBAL' as const, terminalId: null, sucursalId: null },
      { id: 's', alcance: 'SUCURSAL' as const, terminalId: null, sucursalId: 'S1' },
      { id: 't', alcance: 'TERMINAL' as const, terminalId: 'T1', sucursalId: 'S1' },
    ];
    expect(elegirConsecutivo(c, 'T1', 'S1')).toBe('t');
    expect(elegirConsecutivo(c, 'T2', 'S1')).toBe('s');
    expect(elegirConsecutivo(c, 'T2', 'S2')).toBe('g');
    expect(elegirConsecutivo(c.slice(1), null, 'S2')).toBeNull();
  });
});

describe('Alertas preventivas', () => {
  const res = {
    id: '0190d3c4-0000-7000-8000-000000000001',
    tipoDocumento: 'FACTURA_ELECTRONICA' as const,
    numeroResolucion: '18764000001',
    prefijo: 'FE',
    desde: 1,
    hasta: 1000,
    vigenteHasta: '2027-12-31',
    estado: 'ACTIVO' as const,
    usados: 0,
  };

  it('avisa 15 días antes del vencimiento y marca crítica la vencida', () => {
    expect(alertasDeResolucion({ ...res, vigenteHasta: '2026-12-20' }, HOY)).toEqual([]);
    expect(alertasDeResolucion({ ...res, vigenteHasta: '2026-12-19' }, HOY)[0]).toMatchObject({ tipo: 'VENCE_PRONTO', titulo: expect.stringContaining('vence en 15 días') });
    expect(alertasDeResolucion({ ...res, vigenteHasta: HOY }, HOY)[0]?.titulo).toContain('vence hoy');
    expect(alertasDeResolucion({ ...res, vigenteHasta: '2026-12-05' }, HOY)[0]?.titulo).toContain('vence mañana');
    expect(alertasDeResolucion({ ...res, vigenteHasta: '2026-12-03' }, HOY)[0]).toMatchObject({
      tipo: 'VENCIDA',
      severidad: 'CRITICA',
      detalle: expect.stringMatching(/^Venció el 03\/12\/2026\. No se puede emitir factura electrónica de venta/),
    });
    expect(alertasDeResolucion({ ...res, vigenteHasta: '2026-12-03', estado: 'INACTIVO' }, HOY)).toEqual([]);
  });

  it('avisa al 85 % del rango y marca crítico el rango agotado', () => {
    expect(alertasDeResolucion({ ...res, usados: 849 }, HOY)).toEqual([]);
    expect(alertasDeResolucion({ ...res, usados: 850 }, HOY)[0]).toMatchObject({ tipo: 'USO_RANGO', titulo: expect.stringContaining('85 %'), detalle: expect.stringContaining('Quedan 150 de 1.000') });
    expect(alertasDeResolucion({ ...res, usados: 1000 }, HOY)[0]).toMatchObject({ tipo: 'RANGO_AGOTADO', severidad: 'CRITICA' });
  });

  it('alerta del sub-rango de una terminal, sin duplicar la de la resolución', () => {
    const con = { id: res.id, tipoDocumento: 'TIRILLA_POS' as const, prefijo: 'POS', desde: 1, hasta: 100, siguiente: 96, estado: 'ACTIVO' as const, alcanceTexto: 'CAJA-01', cubreResolucionCompleta: false };
    expect(alertasDeConsecutivo(con)[0]).toMatchObject({ tipo: 'USO_RANGO', titulo: 'Documento equivalente POS (POS) · CAJA-01 al 95 %', referencia: { tipo: 'consecutivo' } });
    expect(alertasDeConsecutivo({ ...con, hasta: 1000, siguiente: 870 })[0]?.titulo).toContain('al 86,9 %');
    expect(alertasDeConsecutivo({ ...con, cubreResolucionCompleta: true })).toEqual([]);
    expect(alertasDeConsecutivo({ ...con, estado: 'INACTIVO' })).toEqual([]);
  });

  it('ordena las críticas primero', () => {
    const vence = alertasDeResolucion({ ...res, vigenteHasta: '2026-12-10' }, HOY);
    const agotada = alertasDeResolucion({ ...res, id: '0190d3c4-0000-7000-8000-000000000002', usados: 1000 }, HOY);
    expect(ordenarAlertas([...vence, ...agotada]).map((a) => a.severidad)).toEqual(['CRITICA', 'ADVERTENCIA']);
  });
});