import { cambioEntregas, permisosRuta, sumarCarga, validarCapacidad, validarFechaRuta, veTodasLasRutas } from './despachos';

const camion = { placa: 'TKR123', capacidadKg: '4500', capacidadM3: '18' };

describe('Despachos (RF-16)', () => {
  it('la carga debe caber en peso y en volumen', () => {
    expect(validarCapacidad({ pesoKg: '4500.00', volumenM3: '18.000' }, camion)).toEqual({ ok: true, value: true });
    const pesada = validarCapacidad({ pesoKg: '4500.01', volumenM3: '2.000' }, camion);
    expect(pesada).toMatchObject({ ok: false, error: { codigo: 'CAPACIDAD_EXCEDIDA', detalle: { capacidadKg: '4500' } } });
    expect(!pesada.ok && pesada.error.mensaje).toMatch(/^La carga \(4\.500,01 kg · 2,000 m³\) supera la capacidad de TKR123 \(4\.500,00 kg · 18,000 m³\)$/);
    expect(validarCapacidad({ pesoKg: '10', volumenM3: '18.001' }, camion).ok).toBe(false);
    expect(sumarCarga([{ pesoKg: '1250.50', volumenM3: '2.125' }, { pesoKg: '0.75', volumenM3: '0.001' }])).toEqual({ pesoKg: '1251.25', volumenM3: '2.126' });
    expect(sumarCarga([])).toEqual({ pesoKg: '0.00', volumenM3: '0.000' });
  });

  it('lo que permite la ruta según su estado', () => {
    expect(permisosRuta({ estado: 'PLANEADA', entregas: 2, validadas: 0 }, true)).toEqual({ editar: true, cargar: true, volverAPlanear: false, anular: true });
    expect(permisosRuta({ estado: 'PLANEADA', entregas: 0, validadas: 0 }, true).cargar).toBe(false);
    expect(permisosRuta({ estado: 'EN_CARGUE', entregas: 2, validadas: 0 }, true)).toEqual({ editar: false, cargar: false, volverAPlanear: true, anular: true });
    // Con una entrega ya fuera, la ruta no se devuelve ni se anula
    expect(permisosRuta({ estado: 'EN_CARGUE', entregas: 2, validadas: 1 }, true)).toEqual({ editar: false, cargar: false, volverAPlanear: false, anular: false });
    expect(permisosRuta({ estado: 'EN_RUTA', entregas: 2, validadas: 2 }, true)).toEqual({ editar: false, cargar: false, volverAPlanear: false, anular: false });
    expect(permisosRuta({ estado: 'PLANEADA', entregas: 2, validadas: 0 }, false)).toEqual({ editar: false, cargar: false, volverAPlanear: false, anular: false });
  });

  it('fecha de la planilla entre hoy y 15 días', () => {
    expect(validarFechaRuta('2026-12-31', '2026-12-31').ok).toBe(true);
    expect(validarFechaRuta('2027-01-15', '2026-12-31').ok).toBe(true);
    expect(validarFechaRuta('2027-01-16', '2026-12-31')).toMatchObject({ ok: false, error: { mensaje: 'La ruta se programa con máximo 15 días de anticipación' } });
    expect(validarFechaRuta('2026-12-30', '2026-12-31')).toMatchObject({ ok: false, error: { detalle: { campo: 'fecha' } } });
  });

  it('cambio de entregas y alcance de lectura', () => {
    expect(cambioEntregas(['a', 'b', 'c'], ['c', 'd'])).toEqual({ salen: ['a', 'b'], entran: ['d'] });
    expect(cambioEntregas(['a'], ['a'])).toEqual({ salen: [], entran: [] });
    expect(veTodasLasRutas(true, 'PROPIO')).toBe(true);
    expect(veTodasLasRutas(false, 'PROPIO')).toBe(false);
    expect(veTodasLasRutas(false, 'GLOBAL')).toBe(true);
    expect(veTodasLasRutas(false, undefined)).toBe(false);
  });
});