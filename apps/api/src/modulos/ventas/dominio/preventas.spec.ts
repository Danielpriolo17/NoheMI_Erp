import { clavePar, estadoVistaPreventa, permisosPreventa, totalesPreventa, validarExistencias, veTodasPreventas } from './preventas';

const vendedor = { usuarioId: 'v1', permisos: { 'cotizaciones:leer': 'PROPIO', 'cotizaciones:crear': 'GLOBAL', 'facturacion:leer': 'PROPIO' } } as const;
const cajero = { usuarioId: 'c1', permisos: { 'facturacion:leer': 'PROPIO', 'facturacion:crear': 'GLOBAL' } } as const;
const contador = { usuarioId: 'k1', permisos: { 'cotizaciones:leer': 'GLOBAL', 'facturacion:leer': 'GLOBAL' } } as const;

describe('Preventa de mostrador (RF-14a)', () => {
  it('vence por hora: una abierta expirada se trata como VENCIDA', () => {
    const ahora = new Date('2026-12-28T15:00:00Z');
    expect(estadoVistaPreventa('ABIERTA', new Date('2026-12-28T16:00:00Z'), ahora)).toBe('ABIERTA');
    expect(estadoVistaPreventa('ABIERTA', ahora, ahora)).toBe('VENCIDA');
    expect(estadoVistaPreventa('COBRADA', new Date('2026-12-01T00:00:00Z'), ahora)).toBe('COBRADA');
  });

  it('el vendedor ve las suyas; caja y consulta global ven la fila de la sede', () => {
    expect(veTodasPreventas(vendedor)).toBe(false);
    expect(veTodasPreventas(cajero)).toBe(true);
    expect(veTodasPreventas(contador)).toBe(true);
  });

  it('anula el vendedor dueño o la caja; solo la caja cobra; nada si no está abierta', () => {
    expect(permisosPreventa(vendedor, { vendedorId: 'v1', estado: 'ABIERTA' })).toEqual({ anular: true, cobrar: false });
    expect(permisosPreventa(vendedor, { vendedorId: 'otro', estado: 'ABIERTA' })).toEqual({ anular: false, cobrar: false });
    expect(permisosPreventa(cajero, { vendedorId: 'v1', estado: 'ABIERTA' })).toEqual({ anular: true, cobrar: true });
    expect(permisosPreventa(contador, { vendedorId: 'v1', estado: 'ABIERTA' })).toEqual({ anular: false, cobrar: false });
    expect(permisosPreventa(cajero, { vendedorId: 'v1', estado: 'VENCIDA' })).toEqual({ anular: false, cobrar: false });
  });

  it('suma subtotales e IVA de las líneas', () => {
    expect(totalesPreventa([{ subtotal: '100.10', iva: '19.02' }, { subtotal: '50', iva: '0' }])).toEqual({ subtotal: '150.10', impuestos: '19.02', total: '169.12' });
  });

  it('valida existencias sumando presentaciones del mismo SKU y respeta el bloqueo (CB-02)', () => {
    const lineas = [
      { productoId: 'p1', bodegaId: 'b1', sku: 'CEM', cantidadBase: '30' },
      { productoId: 'p1', bodegaId: 'b1', sku: 'CEM', cantidadBase: '25' },
    ];
    expect(validarExistencias(lineas, new Map([[clavePar('p1', 'b1'), { disponible: '55', bloqueado: false }]]))).toEqual({ ok: true, value: true });
    const corto = validarExistencias(lineas, new Map([[clavePar('p1', 'b1'), { disponible: '50', bloqueado: false }]]));
    expect(!corto.ok && corto.error).toMatchObject({ codigo: 'STOCK_INSUFICIENTE', detalle: { sku: 'CEM', disponible: '50', solicitado: '55' } });
    const bloqueado = validarExistencias(lineas, new Map([[clavePar('p1', 'b1'), { disponible: '500', bloqueado: true }]]));
    expect(!bloqueado.ok && bloqueado.error.codigo).toBe('SKU_BLOQUEADO');
    const sinSaldo = validarExistencias(lineas, new Map());
    expect(!sinSaldo.ok && sinSaldo.error.codigo).toBe('STOCK_INSUFICIENTE');
  });
});