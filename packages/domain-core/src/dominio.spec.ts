import { CERO, dec, minDecimal } from './decimal';
import { codigoDesdePostgres, domainError } from './errors';
import { prorratear } from './prorrateo';
import { aUnidadBase, desdeUnidadBase, expresarEnEmpaques, type UnidadProducto } from './um';
import { costearRecepcion, costoSalida, erosionaMargen, recalcularCpp } from './costeo';
import { disponibilidadKit, evaluarDevolucionKit, explotarKit, type ComponenteKit } from './kits';
import {
  bloquearPorStockFantasma, cancelarCustodia, facturar, ingresar, liberarReserva, registrarSalidaFisica, reservar, retirar,
  saldoVacio, validarSaldo, type SaldoInventario,
} from './inventario';
import { evaluarMermaCorte } from './merma';
import { precioConDescuento, validarPrecioContraCosto } from './precios';
import { type Result, unwrap } from './result';

const ROLLO: UnidadProducto = { codigo: 'ROLLO', factorABase: 100, decimalesPermitidos: 0, esVenta: true, esCompra: true };
const METRO: UnidadProducto = { codigo: 'M', factorABase: 1, decimalesPermitidos: 2, esVenta: true, esCompra: false };
const CM: UnidadProducto = { codigo: 'CM', factorABase: '0.01', decimalesPermitidos: 0, esVenta: true, esCompra: false };
const codigo = <T>(r: Result<T, { codigo: string }>) => (r.ok ? 'OK' : r.error.codigo);
const s = (o: Partial<Record<'fisico' | 'disponible' | 'reservado' | 'custodia', number>>, bloqueado = false): SaldoInventario => ({
  fisico: dec(o.fisico ?? 0), disponible: dec(o.disponible ?? 0), reservado: dec(o.reservado ?? 0), custodia: dec(o.custodia ?? 0), bloqueadoVenta: bloqueado,
});
const plano = (x: SaldoInventario) => ({ f: x.fisico.toNumber(), d: x.disponible.toNumber(), r: x.reservado.toNumber(), c: x.custodia.toNumber() });

describe('Motor de unidades de medida (RF-06)', () => {
  it('10 rollos de 100 m ingresan 1.000 m; 15,5 m y 2 rollos se convierten exacto', () => {
    expect(unwrap(aUnidadBase(10, ROLLO, 'COMPRA')).toString()).toBe('1000');
    expect(unwrap(aUnidadBase('15.5', METRO, 'VENTA')).toString()).toBe('15.5');
    expect(unwrap(aUnidadBase(250, CM, 'VENTA')).toString()).toBe('2.5');
    expect(desdeUnidadBase(1000, ROLLO).toString()).toBe('10');
  });

  it('rechaza UM no habilitada, decimales no permitidos, cantidades y factores inválidos', () => {
    expect(codigo(aUnidadBase(1, METRO, 'COMPRA'))).toBe('UM_NO_HABILITADA');
    expect(codigo(aUnidadBase('1.5', ROLLO, 'VENTA'))).toBe('DECIMALES_NO_PERMITIDOS');
    expect(codigo(aUnidadBase('1.555', METRO, 'VENTA'))).toBe('DECIMALES_NO_PERMITIDOS');
    expect(codigo(aUnidadBase(0, METRO, 'VENTA'))).toBe('VALIDACION');
    expect(codigo(aUnidadBase(1, { ...METRO, factorABase: 0 }, 'VENTA'))).toBe('VALIDACION');
    const fino: UnidadProducto = { codigo: 'MG', factorABase: '0.00001', decimalesPermitidos: 0, esVenta: true, esCompra: false };
    expect(codigo(aUnidadBase(1, fino, 'VENTA'))).toBe('DECIMALES_NO_PERMITIDOS');
  });

  it('expresa saldos en empaques equivalentes', () => {
    expect(expresarEnEmpaques('1234.5', [METRO, ROLLO]).map((p) => `${p.cantidad} ${p.codigo}`)).toEqual(['12 ROLLO', '34.5 M']);
    expect(expresarEnEmpaques('250', [ROLLO]).map((p) => `${p.cantidad} ${p.codigo}`)).toEqual(['2 ROLLO', '50 BASE']);
  });
});

describe('Prorrateo exacto', () => {
  it('reparte sin perder centavos (mayor residuo)', () => {
    const r = unwrap(prorratear(100, [{ clave: 'a', peso: 1 }, { clave: 'b', peso: 1 }, { clave: 'c', peso: 1 }]));
    expect([...r.values()].map(String)).toEqual(['33.34', '33.33', '33.33']);
    expect([...r.values()].reduce((a, b) => a.plus(b), CERO).toString()).toBe('100');
  });
  it('valida entradas', () => {
    expect(codigo(prorratear(10, []))).toBe('VALIDACION');
    expect(codigo(prorratear(10, [{ clave: 'a', peso: -1 }]))).toBe('VALIDACION');
    expect(codigo(prorratear(10, [{ clave: 'a', peso: 0 }]))).toBe('VALIDACION');
  });
});

describe('Costeo: CPP, recepción y margen (RF-08)', () => {
  it('recalcula el CPP solo con entradas', () => {
    // 100 m a $1.000 + 300 m a $1.400 ⇒ (100.000 + 420.000) / 400 = $1.300
    expect(unwrap(recalcularCpp({ cantidad: 100, cpp: 1000 }, { cantidadBase: 300, costoUnitarioBase: 1400 })).toString()).toBe('1300');
    expect(unwrap(recalcularCpp({ cantidad: 0, cpp: 0 }, { cantidadBase: 5, costoUnitarioBase: '333.333333' })).toString()).toBe('333.333333');
    expect(codigo(recalcularCpp({ cantidad: -1, cpp: 1 }, { cantidadBase: 1, costoUnitarioBase: 1 }))).toBe('INVARIANTE_INVENTARIO');
    expect(codigo(recalcularCpp({ cantidad: 1, cpp: 1 }, { cantidadBase: 0, costoUnitarioBase: 1 }))).toBe('VALIDACION');
    expect(costoSalida('15.5', '1300').toString()).toBe('20150');
  });

  it('prorratea flete y seguro por valor de línea', () => {
    const costos = unwrap(costearRecepcion(
      [{ clave: 'cable', cantidadBase: 1000, valorLinea: 800000 }, { clave: 'tubo', cantidadBase: 50, valorLinea: 200000 }],
      90000, 10000,
    ));
    expect(costos.get('cable')?.toString()).toBe('880'); // (800.000 + 80.000) / 1.000
    expect(costos.get('tubo')?.toString()).toBe('4400'); // (200.000 + 20.000) / 50
    const sinGastos = unwrap(costearRecepcion([{ clave: 'x', cantidadBase: 4, valorLinea: 10 }], 0, 0));
    expect(sinGastos.get('x')?.toString()).toBe('2.5');
    expect(codigo(costearRecepcion([{ clave: 'x', cantidadBase: 1, valorLinea: 1 }], -1, 0))).toBe('VALIDACION');
    expect(codigo(costearRecepcion([{ clave: 'x', cantidadBase: 0, valorLinea: 1 }], 0, 0))).toBe('VALIDACION');
    expect(codigo(costearRecepcion([{ clave: 'x', cantidadBase: 1, valorLinea: 0 }], 5, 0))).toBe('VALIDACION');
  });

  it('alerta erosión de margen', () => {
    expect(erosionaMargen(1100, 1000, 15)).toBe(true);
    expect(erosionaMargen(1150, 1000, 15)).toBe(false);
  });
});

describe('Kits (RF-07, CB-06)', () => {
  const kit: ComponenteKit[] = [
    { productoId: 'taladro', cantidadPorKit: 1, precioListaBase: 300000 },
    { productoId: 'brocas', cantidadPorKit: 1, precioListaBase: 60000 },
    { productoId: 'guantes', cantidadPorKit: 2, precioListaBase: 20000 },
  ];

  it('disponibilidad = componente más escaso', () => {
    expect(unwrap(disponibilidadKit(kit, new Map([['taladro', 10], ['brocas', 4], ['guantes', 7]]))).toString()).toBe('3');
    expect(unwrap(disponibilidadKit(kit, new Map([['taladro', 10]]))).toString()).toBe('0');
    expect(codigo(disponibilidadKit([], new Map()))).toBe('KIT_INVALIDO');
    expect(codigo(disponibilidadKit([{ productoId: 'x', cantidadPorKit: 0, precioListaBase: 1 }], new Map()))).toBe('KIT_INVALIDO');
  });

  it('explota y prorratea el precio promocional sin descuadre', () => {
    // Lista: 300.000 + 60.000 + 40.000 = 400.000; promo 360.000 (−10 %)
    const lineas = unwrap(explotarKit(kit, 2, 360000));
    expect(lineas.map((l) => [l.productoId, l.cantidadBase.toString(), l.subtotal.toString()])).toEqual([
      ['taladro', '2', '540000'], ['brocas', '2', '108000'], ['guantes', '4', '72000'],
    ]);
    expect(lineas.reduce((a, l) => a.plus(l.subtotal), CERO).toString()).toBe('720000');
    expect(lineas[2]?.precioUnitarioBase.toString()).toBe('18000');
    expect(codigo(explotarKit(kit, '1.5', 1))).toBe('VALIDACION');
    expect(codigo(explotarKit([], 1, 1))).toBe('KIT_INVALIDO');
  });

  it('devolución de kits completos reembolsa proporcionalmente', () => {
    const lineas = unwrap(explotarKit(kit, 2, 360000));
    const r = unwrap(evaluarDevolucionKit(lineas, kit, new Map([['taladro', 1], ['brocas', 1], ['guantes', 2]])));
    expect(r.tipo).toBe('KITS_COMPLETOS');
    expect(r.kitsDevueltos.toString()).toBe('1');
    expect(r.valorADevolver.toString()).toBe('360000');
  });

  it('devolución de un componente aislado recalcula lo conservado a precio de lista', () => {
    const lineas = unwrap(explotarKit(kit, 1, 360000));
    // Devuelve solo el taladro: conserva brocas (60.000) + 2 guantes (40.000) a lista ⇒ 360.000 − 100.000
    const r = unwrap(evaluarDevolucionKit(lineas, kit, new Map([['taladro', 1]])));
    expect(r.tipo).toBe('RECALCULO_PRECIO_LISTA');
    expect(r.valorADevolver.toString()).toBe('260000');
    // Devuelve solo guantes: lo conservado a lista (360.000) ≥ pagado ⇒ 0
    expect(unwrap(evaluarDevolucionKit(lineas, kit, new Map([['guantes', 2]]))).valorADevolver.toString()).toBe('0');
    expect(codigo(evaluarDevolucionKit(lineas, kit, new Map([['martillo', 1]])))).toBe('KIT_INVALIDO');
    expect(codigo(evaluarDevolucionKit(lineas, kit, new Map([['taladro', 2]])))).toBe('CUSTODIA_EXCEDIDA');
  });
});

describe('Inventario tridimensional (RF-15, CB-02, CB-04, CB-06)', () => {
  it('flujo completo: recibir → facturar 300 → retirar 50 → cancelar 100', () => {
    let x = unwrap(ingresar(saldoVacio(), 300));
    x = unwrap(facturar(x, 300));
    expect(plano(x)).toEqual({ f: 300, d: 0, r: 0, c: 300 });
    x = unwrap(registrarSalidaFisica(x, 50));
    expect(plano(x)).toEqual({ f: 250, d: 0, r: 0, c: 250 });
    x = unwrap(cancelarCustodia(x, 100));
    expect(plano(x)).toEqual({ f: 250, d: 100, r: 0, c: 150 });
    expect(codigo(registrarSalidaFisica(x, 151))).toBe('CUSTODIA_EXCEDIDA');
    expect(codigo(cancelarCustodia(x, 151))).toBe('CUSTODIA_EXCEDIDA');
  });

  it('stock insuficiente devuelve el saldo vigente (CB-04)', () => {
    const r = facturar(s({ fisico: 3, disponible: 3 }), 4);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.detalle).toEqual({ disponible: '3', solicitado: '4' });
  });

  it('reservas de cotización se consumen al facturar', () => {
    let x = unwrap(reservar(s({ fisico: 10, disponible: 10 }), 6));
    expect(plano(x)).toEqual({ f: 10, d: 4, r: 6, c: 0 });
    x = unwrap(facturar(x, 8, 6));
    expect(plano(x)).toEqual({ f: 10, d: 2, r: 0, c: 8 });
    expect(codigo(reservar(x, 3))).toBe('STOCK_INSUFICIENTE');
    expect(codigo(liberarReserva(x, 1))).toBe('VALIDACION');
    expect(codigo(facturar(x, 1, 1))).toBe('VALIDACION');
    expect(plano(unwrap(liberarReserva(unwrap(reservar(x, 2)), 2)))).toEqual(plano(x));
  });

  it('SKU bloqueado por stock fantasma no se vende (CB-02)', () => {
    const x = bloquearPorStockFantasma(s({ fisico: 5, disponible: 5 }));
    expect(codigo(facturar(x, 1))).toBe('SKU_BLOQUEADO');
  });

  it('retiros, validaciones e invariante', () => {
    expect(plano(unwrap(retirar(s({ fisico: 5, disponible: 5 }), 2)))).toEqual({ f: 3, d: 3, r: 0, c: 0 });
    expect(codigo(retirar(s({ fisico: 1, disponible: 1 }), 2))).toBe('STOCK_INSUFICIENTE');
    for (const op of [ingresar, reservar, liberarReserva, registrarSalidaFisica, cancelarCustodia, retirar]) {
      expect(codigo(op(saldoVacio(), 0))).toBe('VALIDACION');
    }
    expect(codigo(facturar(saldoVacio(), -1))).toBe('VALIDACION');
    expect(codigo(validarSaldo(s({ fisico: 1, disponible: 2 })))).toBe('INVARIANTE_INVENTARIO');
    expect(codigo(validarSaldo(s({ fisico: -1, disponible: -1 })))).toBe('INVARIANTE_INVENTARIO');
  });
});

describe('Merma técnica de corte (CB-05)', () => {
  const acum = { salidasMes: 500, mermaMes: 8, umbralSuperado: false };
  it('permite hasta el tope y bloquea al superarlo', () => {
    expect(unwrap(evaluarMermaCorte(acum, 2, 2)).porcentajeResultante).toBe('2.0000');
    expect(codigo(evaluarMermaCorte(acum, 3, 2))).toBe('MERMA_EXCEDIDA');
    expect(codigo(evaluarMermaCorte({ ...acum, umbralSuperado: true }, 1, 2))).toBe('MERMA_EXCEDIDA');
    expect(codigo(evaluarMermaCorte({ ...acum, salidasMes: 0 }, 1, 2))).toBe('MERMA_EXCEDIDA');
    expect(codigo(evaluarMermaCorte(acum, 0, 2))).toBe('VALIDACION');
  });
});

describe('Precio contra costo y margen (RF-12, CB-07 barrera 4)', () => {
  it('bloqueo duro bajo costo; aprobación entre costo y margen mínimo', () => {
    expect(codigo(validarPrecioContraCosto(999, 1000, 15))).toBe('PRECIO_BAJO_COSTO');
    const r = unwrap(validarPrecioContraCosto(1100, 1000, 15));
    expect(r.estado).toBe('REQUIERE_APROBACION');
    if (r.estado === 'REQUIERE_APROBACION') expect(r.precioMinimo.toString()).toBe('1150');
    expect(unwrap(validarPrecioContraCosto(1150, 1000, 15)).estado).toBe('PERMITIDO');
    expect(codigo(validarPrecioContraCosto(-1, 1000, 15))).toBe('VALIDACION');
  });
  it('aplica descuentos dentro de rango', () => {
    expect(unwrap(precioConDescuento(20000, '12.5')).toString()).toBe('17500');
    expect(codigo(precioConDescuento(100, 101))).toBe('VALIDACION');
  });
});

describe('Errores y utilidades', () => {
  it('traduce SQLSTATE NH y CHECKs a códigos de dominio', () => {
    expect(codigoDesdePostgres('NH060', undefined)).toBe('QR_UTILIZADO');
    expect(codigoDesdePostgres('23514', 'inventario_saldo_no_negativo_chk')).toBe('STOCK_INSUFICIENTE');
    expect(codigoDesdePostgres('23514', 'otro_chk')).toBeNull();
    expect(codigoDesdePostgres('23505', undefined)).toBeNull();
    expect(domainError('SOD', 'x')).toEqual({ codigo: 'SOD', mensaje: 'x' });
    expect(domainError('SOD', 'x', { a: 1 }).detalle).toEqual({ a: 1 });
    expect(() => minDecimal([])).toThrow(RangeError);
  });
});
