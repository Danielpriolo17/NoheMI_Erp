import { advertenciasTerminal, consecutivosDeTerminal, validarCambioSucursal, validarTerminal } from './terminal';

const codigo = (r: { ok: boolean; error?: { codigo: string } }) => (r.ok ? 'OK' : r.error?.codigo);

describe('Configuración de terminales (RF-04)', () => {
  const sucursal = { activa: true };
  const bodega = { sucursalId: 'S1', activa: true, permiteFacturacion: true };
  const pos = { tipo: 'POS' as const, sucursalId: 'S1', bodegaDescargaId: 'B1' };

  it('valida sucursal y bodega de descarga', () => {
    expect(codigo(validarTerminal(pos, { sucursal, bodega }))).toBe('OK');
    expect(codigo(validarTerminal({ ...pos, bodegaDescargaId: null }, { sucursal, bodega: null }))).toBe('OK');
    expect(codigo(validarTerminal(pos, { sucursal: null, bodega }))).toBe('NO_ENCONTRADO');
    expect(codigo(validarTerminal(pos, { sucursal: { activa: false }, bodega }))).toBe('VALIDACION');
    expect(codigo(validarTerminal(pos, { sucursal, bodega: null }))).toBe('NO_ENCONTRADO');
    expect(codigo(validarTerminal(pos, { sucursal, bodega: { ...bodega, sucursalId: 'S2' } }))).toBe('VALIDACION');
    expect(codigo(validarTerminal(pos, { sucursal, bodega: { ...bodega, activa: false } }))).toBe('VALIDACION');
    expect(codigo(validarTerminal(pos, { sucursal, bodega: { ...bodega, permiteFacturacion: false } }))).toBe('VALIDACION');
    expect(codigo(validarTerminal({ ...pos, tipo: 'COLECTOR' }, { sucursal, bodega: { ...bodega, permiteFacturacion: false } }))).toBe('OK');
  });

  it('no cambia de sucursal una terminal con consecutivos propios', () => {
    expect(codigo(validarCambioSucursal({ sucursalId: 'S1', consecutivosPropios: 1 }, 'S2'))).toBe('VALIDACION');
    expect(codigo(validarCambioSucursal({ sucursalId: 'S1', consecutivosPropios: 1 }, 'S1'))).toBe('OK');
    expect(codigo(validarCambioSucursal({ sucursalId: 'S1', consecutivosPropios: 0 }, 'S2'))).toBe('OK');
  });

  it('resuelve la numeración de cada documento con precedencia terminal > sucursal > global', () => {
    const activos = [
      { id: 'g', alcance: 'GLOBAL' as const, terminalId: null, sucursalId: null, tipoDocumento: 'TIRILLA_POS' as const, prefijo: 'POS' },
      { id: 't', alcance: 'TERMINAL' as const, terminalId: 'T1', sucursalId: 'S1', tipoDocumento: 'TIRILLA_POS' as const, prefijo: 'C1' },
      { id: 's', alcance: 'SUCURSAL' as const, terminalId: null, sucursalId: 'S1', tipoDocumento: 'REMISION' as const, prefijo: 'REM' },
      { id: 'otra', alcance: 'SUCURSAL' as const, terminalId: null, sucursalId: 'S9', tipoDocumento: 'RECIBO_CAJA' as const, prefijo: 'RC' },
    ];
    expect(consecutivosDeTerminal({ id: 'T1', sucursalId: 'S1' }, activos).map((c) => c.id)).toEqual(['t', 's']);
    expect(consecutivosDeTerminal({ id: 'T2', sucursalId: 'S1' }, activos).map((c) => c.id)).toEqual(['g', 's']);
  });

  it('advierte la configuración incompleta solo en cajas POS activas', () => {
    const perifericos = { cajonMonedero: false, lectorCodigoBarras: true };
    const caja = { tipo: 'POS' as const, bodegaDescargaId: null, perifericos, activa: true };
    expect(advertenciasTerminal(caja, [])).toHaveLength(4);
    const completa = advertenciasTerminal(
      { ...caja, bodegaDescargaId: 'B1', perifericos: { ...perifericos, impresoraTirillas: 'EPSON TM-T20', anchoTirillaMm: 80 } },
      [{ tipoDocumento: 'TIRILLA_POS' }, { tipoDocumento: 'FACTURA_CONTINGENCIA' }],
    );
    expect(completa).toEqual([]);
    expect(advertenciasTerminal({ ...caja, tipo: 'COLECTOR' }, [])).toEqual([]);
    expect(advertenciasTerminal({ ...caja, activa: false }, [])).toEqual([]);
  });
});