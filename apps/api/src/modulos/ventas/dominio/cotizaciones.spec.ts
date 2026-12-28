import { contextoDescuentosCotizacion } from '@nohemi/contracts';
import {
  codigoTicket, conIva, estadoTrasConversion, estadoVista, numeroCotizacion, parametroEntero, permisosCotizacion, planConversion, porcentaje, sumarDias,
  totalesCotizacion, validarReserva,
} from './cotizaciones';

describe('cotizaciones · numeración, vigencia y totales', () => {
  it('numera cotizaciones y tickets de preventa', () => {
    expect(numeroCotizacion(42)).toBe('COT-000042');
    expect(codigoTicket(7n)).toBe('PV00000007');
  });

  it('suma días de calendario cruzando meses y años', () => {
    expect(sumarDias('2026-12-22', 15)).toBe('2027-01-06');
    expect(sumarDias('2028-02-28', 1)).toBe('2028-02-29');
  });

  it('una emitida o convertida en parte se ve vencida al pasar su vigencia; las demás no cambian', () => {
    expect(estadoVista('EMITIDA', '2026-12-21', '2026-12-22')).toBe('VENCIDA');
    expect(estadoVista('CONVERTIDA_PARCIAL', '2026-12-21', '2026-12-22')).toBe('VENCIDA');
    expect(estadoVista('EMITIDA', '2026-12-22', '2026-12-22')).toBe('EMITIDA');
    expect(estadoVista('CONVERTIDA', '2020-01-01', '2026-12-22')).toBe('CONVERTIDA');
    expect(estadoVista('BORRADOR', '2020-01-01', '2026-12-22')).toBe('BORRADOR');
  });

  it('el total suma subtotal, IVA y el flete sin IVA', () => {
    const t = totalesCotizacion(
      [
        { subtotal: '100000.00', iva: '19000.00' },
        { subtotal: '50000.50', iva: '0.00' },
      ],
      '35000',
    );
    expect(t).toEqual({ subtotal: '150000.50', impuestos: '19000.00', valorFlete: '35000.00', total: '204000.50' });
    expect(conIva('29411.764706', '19')).toBe('35000.00');
  });
});

describe('planConversion (RF-13 conversión total o parcial)', () => {
  const lineas = [
    { id: 'a', sku: 'CEM', factor: '1', cantidadBase: '100', convertidaBase: '30', reservadaBase: '50' },
    { id: 'b', sku: 'VAR', factor: '6', cantidadBase: '60', convertidaBase: '0', reservadaBase: '0' },
  ];

  it('convierte hasta lo pendiente en la presentación cotizada y libera la reserva de esas unidades', () => {
    const r = planConversion(lineas, [
      { lineaId: 'a', cantidad: '40' },
      { lineaId: 'b', cantidad: '2.5' },
    ]);
    expect(r.ok && r.value).toEqual([
      { lineaId: 'a', cantidad: '40', cantidadBase: '40', liberarBase: '40' },
      { lineaId: 'b', cantidad: '2.5', cantidadBase: '15', liberarBase: '0' },
    ]);
  });

  it('rechaza más de lo pendiente, líneas ajenas y repetidas', () => {
    const exceso = planConversion(lineas, [{ lineaId: 'a', cantidad: '70.01' }]);
    expect(!exceso.ok && exceso.error.mensaje).toBe('CEM: solo quedan 70 por convertir');
    expect(planConversion(lineas, [{ lineaId: 'x', cantidad: '1' }]).ok).toBe(false);
    expect(planConversion(lineas, [{ lineaId: 'b', cantidad: '1' }, { lineaId: 'b', cantidad: '1' }]).ok).toBe(false);
  });

  it('queda convertida cuando no hay nada pendiente', () => {
    expect(estadoTrasConversion([{ cantidadBase: '10', convertidaBase: '10' }])).toBe('CONVERTIDA');
    expect(estadoTrasConversion([{ cantidadBase: '10', convertidaBase: '10' }, { cantidadBase: '5', convertidaBase: '4' }])).toBe('CONVERTIDA_PARCIAL');
  });
});

describe('reserva temporal, parámetros y porcentajes', () => {
  it('respeta el máximo de horas y el interruptor de reservas', () => {
    expect(validarReserva(0, 0)).toEqual({ ok: true, value: 0 });
    expect(validarReserva(24, 48)).toEqual({ ok: true, value: 24 });
    expect(validarReserva(49, 48).ok).toBe(false);
    expect(validarReserva(1, 0).ok).toBe(false);
  });

  it('lee parámetros enteros con respaldo y calcula porcentajes sin dividir por cero', () => {
    expect(parametroEntero('15', 30, 1, 90)).toBe(15);
    expect(parametroEntero(500, 30, 1, 90)).toBe(30);
    expect(parametroEntero('x', 12, 1, 72)).toBe(12);
    expect(porcentaje(1, 3)).toBe('33.3');
    expect(porcentaje(5, 0)).toBe('0.0');
  });

  it('el contexto de la autorización ignora líneas sin descuento y no depende del orden', () => {
    const a = contextoDescuentosCotizacion('c1', [
      { productoUnidadId: 'z', descuentoManualPct: '8' },
      { productoUnidadId: 'a', descuentoManualPct: '12.5' },
      { productoUnidadId: 'm', descuentoManualPct: '0' },
    ]);
    expect(a).toEqual({ cotizacionId: 'c1', descuentos: [['a', '12.50'], ['z', '8.00']] });
  });
});

describe('permisosCotizacion (matriz RBAC)', () => {
  const vendedor = { usuarioId: 'v1', permisos: { 'cotizaciones:leer': 'PROPIO', 'cotizaciones:crear': 'GLOBAL', 'cotizaciones:editar': 'PROPIO' } } as const;
  const admin = { usuarioId: 'ad', permisos: { 'cotizaciones:leer': 'GLOBAL', 'cotizaciones:crear': 'GLOBAL', 'cotizaciones:editar': 'GLOBAL', 'cotizaciones:anular': 'GLOBAL' } } as const;

  it('el vendedor edita, emite y descarta sus borradores; convierte y envía sus emitidas, pero no las anula', () => {
    expect(permisosCotizacion(vendedor, { vendedorId: 'v1', estado: 'BORRADOR' })).toEqual({ editar: true, emitir: true, convertir: false, anular: true, duplicar: true, enviar: false });
    expect(permisosCotizacion(vendedor, { vendedorId: 'v1', estado: 'VENCIDA' })).toEqual({ editar: false, emitir: false, convertir: true, anular: false, duplicar: true, enviar: true });
    expect(permisosCotizacion(vendedor, { vendedorId: 'otro', estado: 'EMITIDA' })).toMatchObject({ convertir: false, enviar: false });
  });

  it('el administrador anula emitidas y nada se hace sobre convertidas o anuladas', () => {
    expect(permisosCotizacion(admin, { vendedorId: 'v1', estado: 'CONVERTIDA_PARCIAL' }).anular).toBe(true);
    expect(permisosCotizacion(admin, { vendedorId: 'v1', estado: 'CONVERTIDA' })).toEqual({ editar: false, emitir: false, convertir: false, anular: false, duplicar: true, enviar: true });
    expect(permisosCotizacion(admin, { vendedorId: 'v1', estado: 'ANULADA' })).toMatchObject({ convertir: false, anular: false, enviar: false });
  });
});